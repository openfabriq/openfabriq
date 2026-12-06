import { mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
	type ContentBlock,
	type LoadSessionResponse,
	type McpServer,
	type NewSessionResponse,
	PROTOCOL_VERSION,
	type ResumeSessionResponse,
} from "@agentclientprotocol/sdk";
import type { Runtime } from "@openfabriq/core";
import {
	type AcpCommand,
	type AcpProcess,
	startAcp,
} from "../agent/acp/client.js";
import { modelOption, sessionCost, stopFailure } from "../agent/acp/events.js";
import { permissionAnswer } from "../agent/acp/permissions.js";
import { inSandbox } from "../agent/acp/sandbox.js";
import { BRIDGE_SERVER, startBridge } from "../agent/mcp-bridge/server.js";
import {
	CHAT_STATE,
	chatSandbox,
	hiddenFromChat,
	machineSockets,
	runTemp,
} from "../agent/sandbox.js";
import { errorText } from "../files.js";
import { engineSecretPaths } from "../state/secrets.js";
import { stopProcessesIn } from "../workspace/processes.js";
import { acpChatEvents } from "./acp-events.js";
import type { ChatCapabilities, ChatRuntime, ChatSession } from "./chat.js";
import type { ChatEvent } from "./events.js";

// The chat on an ACP runtime: one process per turn, which resumes the conversation from the state
// the runtime keeps in the project's folder, read only, with the chat's tools through the bridge.

/** After a cancel, how long the agent has to end its turn before its process is stopped. */
const GRACE_MS = 5000;

const text = (value: string): ContentBlock => ({ type: "text", text: value });

/** How an ACP runtime starts its agent for a chat turn: its profile builds this. */
export interface AcpChatStart extends AcpCommand {
	modelHosts?: string[];
	/** The runtime gives the agent the chat's instructions itself (its settings). */
	instructionsGiven?: boolean;
	/** false: the runtime does not know the model's price, so the turn's cost is not measured. */
	priced?: boolean;
	/** Once the session has started or resumed: the runtime has read its settings. */
	afterSession?: () => void;
}

/** Events that arrive while a request waits: the generator yields them as they come. */
function eventQueue() {
	const events: ChatEvent[] = [];
	let wake = () => {};
	return {
		push(...more: ChatEvent[]) {
			events.push(...more);
			wake();
		},
		/** Yields what arrives until `until` settles, then what is left. */
		async *drain<T>(until: Promise<T>): AsyncGenerator<ChatEvent, T> {
			let settled = false;
			const done = until.finally(() => {
				settled = true;
				wake();
			});
			while (true) {
				while (events.length) yield events.shift() as ChatEvent;
				if (settled) return await done;
				await new Promise<void>((resolve) => {
					wake = resolve;
				});
			}
		},
	};
}

/**
 * A chat runtime on ACP: `prepare` gives the command that starts its agent for a turn, its state in
 * `state`, the runtime's folder of the project's chat, and the rest in `temp`, gone at the turn's end.
 * The agent runs in the chat's sandbox; `sandbox: false` is for the tests of the protocol alone.
 */
export function acpChat(
	id: Runtime,
	capabilities: ChatCapabilities,
	prepare: (session: ChatSession, temp: string, state: string) => AcpChatStart,
	{ sandbox = true, graceMs = GRACE_MS } = {},
): ChatRuntime {
	return {
		id,
		capabilities,
		async *turn(session) {
			const started = Date.now();
			const state = join(session.dir, CHAT_STATE, id);
			mkdirSync(state, { recursive: true, mode: 0o700 });
			const temp = runTemp();
			const queue = eventQueue();
			const budget = session.factory.limits.usd_per_run;
			let agent: AcpProcess | undefined;
			let bridge: Awaited<ReturnType<typeof startBridge>> | undefined;
			let sessionId = session.sessionId;
			let priced = true;
			let costUsd: number | undefined;
			let overBudget = false;
			/** Replayed history of session/load is not this turn's. */
			let live = false;
			const timers: NodeJS.Timeout[] = [];
			const stop = () => {
				if (sessionId)
					void agent?.connection.agent
						.notify("session/cancel", { sessionId })
						.catch(() => {});
				timers.push(
					setTimeout(() => agent?.kill("SIGTERM"), graceMs),
					setTimeout(() => agent?.kill("SIGKILL"), 2 * graceMs),
				);
			};
			session.abort.signal.addEventListener("abort", stop);
			try {
				bridge = await startBridge(session.tools, temp);
				const {
					modelHosts = [],
					instructionsGiven = false,
					priced: known = true,
					afterSession,
					...command
				} = prepare(session, temp, state);
				priced = known;
				const cwd = join(session.dir, "repo");
				const sandboxed = sandbox
					? await inSandbox(
							command,
							chatSandbox({
								temp,
								state,
								modelHosts,
								engineSecrets: engineSecretPaths(),
								hidden: hiddenFromChat(session.dir, state),
								...(process.platform === "linux"
									? { sockets: machineSockets(cwd, temp) }
									: {}),
							}),
							temp,
							modelHosts,
						)
					: command;
				agent = startAcp(sandboxed, join(temp, "transcript.jsonl"), {
					onUpdate: ({ update }) => {
						if (!live) return;
						queue.push(...acpChatEvents(update));
						const cost = sessionCost(update);
						if (cost === undefined || !priced) return;
						costUsd = cost;
						// The cost arrives at the end of a turn: the turn that crosses the budget is the last.
						if (cost - session.costBefore > budget && !overBudget) {
							overBudget = true;
							stop();
						}
					},
					// Read only: the chat's runtime gets no write, no shell and no web (S12).
					onPermission: (request) => permissionAnswer(request, ["read"]),
				});
				const api = agent.connection.agent;
				const init = await api.request("initialize", {
					protocolVersion: PROTOCOL_VERSION,
					clientCapabilities: {
						fs: { readTextFile: false, writeTextFile: false },
						terminal: false,
					},
					clientInfo: { name: "openfabriq", version: "1" },
				});
				const caps = init.agentCapabilities;
				const systemPrompt =
					!instructionsGiven && !!caps?.sessionCapabilities?.systemPrompt;
				const mcpServers: McpServer[] = [
					{
						name: BRIDGE_SERVER,
						command: bridge.stdio.command,
						args: bridge.stdio.args,
						env: Object.entries(bridge.stdio.env).map(([name, value]) => ({
							name,
							value,
						})),
					},
				];
				const instructions = {
					cwd,
					mcpServers,
					...(systemPrompt
						? {
								systemPrompt: {
									mode: "append" as const,
									content: [text(session.instructions)],
								},
							}
						: {}),
				};
				let options: Parameters<typeof modelOption>[0];
				if (sessionId) {
					const params = { sessionId, ...instructions };
					if (caps?.sessionCapabilities?.resume) {
						const resumed: ResumeSessionResponse = await api.request(
							"session/resume",
							params,
						);
						options = resumed.configOptions;
					} else if (caps?.loadSession) {
						const loaded: LoadSessionResponse = await api.request(
							"session/load",
							params,
						);
						options = loaded.configOptions;
					} else {
						yield {
							type: "error",
							message: `${id} cannot continue an earlier conversation: start a new one.`,
						};
						return;
					}
				} else {
					const created: NewSessionResponse = await api.request(
						"session/new",
						instructions,
					);
					sessionId = created.sessionId;
					options = created.configOptions;
					yield { type: "session", sessionId: created.sessionId };
				}
				const option = modelOption(options, session.model);
				if (option && "refused" in option) {
					yield { type: "error", message: option.refused };
					return;
				}
				if (option)
					await api.request("session/set_config_option", {
						sessionId,
						configId: option.configId,
						value: session.model,
					});
				afterSession?.();
				live = true;
				// Without a system prompt, the agent reads the instructions with the first message.
				const prompt =
					systemPrompt || instructionsGiven || session.sessionId
						? [text(session.message)]
						: [text(session.instructions), text(session.message)];
				const { stopReason } = yield* queue.drain(
					api.request("session/prompt", { sessionId, prompt }),
				);
				const failure = overBudget
					? "stopped at the cost limit of the factory (usd_per_run)"
					: session.abort.signal.aborted
						? undefined
						: stopFailure(stopReason);
				if (failure) yield { type: "error", message: failure };
				yield {
					type: "done",
					costUsd:
						costUsd === undefined
							? 0
							: Math.max(0, costUsd - session.costBefore),
					durationMs: Date.now() - started,
					...(priced && costUsd !== undefined ? {} : { unmeasured: true }),
				};
			} catch (error) {
				if (!session.abort.signal.aborted)
					yield { type: "error", message: errorText(error) };
			} finally {
				session.abort.signal.removeEventListener("abort", stop);
				for (const t of timers) clearTimeout(t);
				agent?.kill("SIGKILL");
				await agent?.exited;
				await bridge?.close();
				await stopProcessesIn(temp);
				await rm(temp, { recursive: true, force: true });
			}
		},
	};
}
