import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import type { Runtime } from "@openfabriq/core";
import { startAcp } from "../agent/acp/client.js";
import { fromModel, sessionCost, stopFailure } from "../agent/acp/events.js";
import { permissionAnswer } from "../agent/acp/permissions.js";
import { inSandbox } from "../agent/acp/sandbox.js";
import {
	type AcpStart,
	acpHold,
	chooseModel,
	GRACE_MS,
	notACommand,
	openSession,
	text,
} from "../agent/acp/session.js";
import { startBridge } from "../agent/mcp-bridge/server.js";
import {
	CHAT_STATE,
	chatSandbox,
	hiddenFromChat,
	machineSockets,
	runTemp,
} from "../agent/sandbox.js";
import { errorText } from "../files.js";
import { engineSecretPaths } from "../state/secrets.js";
import { acpChatEvents } from "./acp-events.js";
import type { ChatRuntime, ChatSession } from "./chat.js";
import type { ChatEvent } from "./events.js";

// The chat on an ACP runtime: one process per turn, which resumes the conversation from the state
// the runtime keeps in the project's folder, read only, with the chat's tools through the bridge.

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
			// A turn the person stops leaves its request to fail once the process ends: never unhandled.
			done.catch(() => {});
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
	prepare: (session: ChatSession, temp: string, state: string) => AcpStart,
	{ sandbox = true, graceMs = GRACE_MS } = {},
): ChatRuntime {
	return {
		id,
		async *turn(session) {
			const started = Date.now();
			const state = join(session.dir, CHAT_STATE, id);
			mkdirSync(state, { recursive: true, mode: 0o700 });
			const temp = runTemp();
			const hold = acpHold(temp, graceMs);
			const stop = () => hold.stop();
			const queue = eventQueue();
			const budget = session.factory.limits.usd_per_run;
			hold.sessionId = session.sessionId;
			let priced = true;
			let costUsd: number | undefined;
			let overBudget = false;
			let overTime = false;
			let reachedModel = false;
			/** Replayed history of session/load is not this turn's. */
			let live = false;
			/** How the turn ended, with its cost: also when a limit had to kill the agent. */
			const end = (stopReason?: Parameters<typeof stopFailure>[0]) => {
				const failure = overBudget
					? "stopped at the cost limit of the factory (usd_per_run)"
					: overTime
						? `stopped after ${session.factory.limits.minutes_per_run} minutes (minutes_per_run)`
						: session.abort.signal.aborted || stopReason === undefined
							? undefined
							: stopFailure(stopReason);
				const measured = priced && costUsd !== undefined;
				const events: ChatEvent[] = failure
					? [{ type: "error", message: failure }]
					: [];
				events.push({
					type: "done",
					// Unpriced, the turn counts its whole budget once the model answered, as a run does.
					costUsd:
						measured && costUsd !== undefined
							? Math.max(0, costUsd - session.costBefore)
							: reachedModel
								? budget
								: 0,
					durationMs: Date.now() - started,
					...(measured
						? { costBasis: "estimate" as const }
						: reachedModel
							? { costBasis: "budget" as const }
							: {}),
				});
				return events;
			};
			session.abort.signal.addEventListener("abort", stop);
			// A turn whose cost is not measured is still bounded, as a run is.
			hold.after(session.factory.limits.minutes_per_run * 60_000, () => {
				overTime = true;
				stop();
			});
			try {
				const {
					modelHosts = [],
					readable = [],
					instructionsGiven = false,
					priced: known = true,
					afterSession,
					...command
				} = prepare(session, temp, state);
				priced = known;
				hold.bridge = await startBridge(session.tools, temp);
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
				hold.agent = startAcp(sandboxed, undefined, {
					onUpdate: ({ update }) => {
						if (!live) return;
						if (fromModel(update)) reachedModel = true;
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
					// Read only: the chat's runtime gets no write, no shell and no web.
					onPermission: (request) =>
						permissionAnswer(request, ["read"], [cwd, ...readable]),
				});
				const api = hold.agent.connection.agent;
				const { caps, systemPrompt, params } = await openSession(api, {
					cwd,
					bridge: hold.bridge,
					instructions: session.instructions,
					instructionsGiven,
				});
				let options: SessionConfigOption[] | null | undefined;
				let sessionId = session.sessionId;
				if (sessionId) {
					const resume = { sessionId, ...params };
					if (caps?.sessionCapabilities?.resume)
						options = (await api.request("session/resume", resume))
							.configOptions;
					else if (caps?.loadSession)
						options = (await api.request("session/load", resume)).configOptions;
					else {
						yield {
							type: "error",
							message: `${id} cannot continue an earlier conversation: start a new one.`,
						};
						return;
					}
				} else {
					const created = await api.request("session/new", params);
					sessionId = created.sessionId;
					hold.sessionId = sessionId;
					options = created.configOptions;
					yield { type: "session", sessionId };
				}
				const refused = await chooseModel(
					api,
					sessionId,
					options,
					session.model,
				);
				if (refused) {
					yield { type: "error", message: refused };
					return;
				}
				afterSession?.();
				live = true;
				// Without a system prompt, the agent reads the instructions with the first message.
				const prompt =
					systemPrompt || instructionsGiven || session.sessionId
						? [text(session.message)]
						: [text(session.instructions), text(session.message)];
				const { stopReason } = yield* queue.drain(
					api.request("session/prompt", {
						sessionId,
						prompt: notACommand(prompt),
					}),
				);
				yield* end(stopReason);
			} catch (error) {
				// A limit that had to stop the agent ends the turn as the limit, with its cost.
				if (overBudget || overTime) yield* end();
				else if (!session.abort.signal.aborted)
					yield { type: "error", message: errorText(error) };
			} finally {
				session.abort.signal.removeEventListener("abort", stop);
				await hold.close();
			}
		},
	};
}
