import { cpSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
	type ContentBlock,
	type McpServer,
	PROTOCOL_VERSION,
} from "@agentclientprotocol/sdk";
import { stopProcessesIn } from "../../workspace/processes.js";
import {
	BRIDGE_SERVER,
	type Bridge,
	startBridge,
} from "../mcp-bridge/server.js";
import type { AgentLauncher, AgentRun } from "../port.js";
import { runTemp } from "../sandbox.js";
import { type AcpCommand, type AcpProcess, startAcp } from "./client.js";
import {
	type AcpRunState,
	acpResult,
	fromModel,
	modelOption,
	sessionCost,
	stopFailure,
	toolEnded,
	toolStep,
} from "./events.js";
import { permissionAnswer } from "./permissions.js";
import { sandboxedAcp } from "./sandbox.js";

// A run on an ACP agent: one session, the run's prompt, then the factory's checks at each stop,
// within the run's time and budget.

/**
 * How many times the stop may send the agent back to work in one run.
 * shortcut: a fixed bound, as Claude Code has none of its own here; a factory setting if one needs more.
 */
export const MAX_STOP_ROUNDS = 10;

/** After a cancel, how long the agent has to end its turn before its process is stopped. */
const GRACE_MS = 5000;

const text = (value: string): ContentBlock => ({ type: "text", text: value });

/** How an ACP runtime starts its agent for a run: its command, and the hosts its model is served from. */
export interface AcpStart extends AcpCommand {
	modelHosts?: string[];
	/** The runtime gives the agent its instructions itself (its settings): the client sends none. */
	instructionsGiven?: boolean;
	/** false: the runtime does not know the model's price, so its cost is not measured. */
	priced?: boolean;
	/** Once the session has started: the runtime has read its settings. */
	afterSession?: () => void;
}

/**
 * The run with its skills copied into its temp folder: the agent's sandbox hides the project's runs,
 * where the engine builds the skills folder.
 */
function withSkillsIn(temp: string, run: AgentRun): AgentRun {
	if (!run.skills) return run;
	const skills = join(temp, "skills");
	cpSync(run.skills, skills, { recursive: true });
	return { ...run, skills };
}

/**
 * A launcher for an ACP runtime: `prepare` gives the command that starts its agent for a run, with
 * its state in `temp`, the run's temp folder, gone at its end. The agent runs in its sandbox;
 * `sandbox: false` is for the tests of the protocol alone.
 */
export function acpAgent(
	prepare: (run: AgentRun, temp: string) => AcpStart,
	{ graceMs = GRACE_MS, sandbox = true } = {},
): AgentLauncher {
	return async (run) => {
		const state: AcpRunState = { reachedModel: false, turns: 0 };
		let priced = true;
		let sessionId: string | undefined;
		const temp = runTemp();
		let agent: AcpProcess | undefined;
		const start = async (command: AcpCommand) =>
			startAcp(command, run.transcript, {
				onUpdate: ({ update }) => {
					if (fromModel(update)) state.reachedModel = true;
					const step = toolStep(update);
					if (step) run.onStep?.(step);
					if (toolEnded(update)) run.stop?.afterTool();
					const cost = sessionCost(update);
					// Unpriced, the run counts its whole budget once the model answered.
					if (cost === undefined || !priced) return;
					state.costUsd = cost;
					// The cost arrives at the end of a turn: the turn that crosses the budget is the last.
					if (cost > run.budgetUsd && !state.limit) {
						state.limit = "budget";
						stop();
					}
				},
				onPermission: (request) => permissionAnswer(request, run.tools),
			});
		const timers: NodeJS.Timeout[] = [];
		let bridge: Bridge | undefined;
		/** Cancels the turn, then stops the process if the agent does not end it. */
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
		timers.push(
			setTimeout(() => {
				state.limit ??= "time";
				stop();
			}, run.timeoutMs),
		);
		try {
			// The engine's tools and the factory's, through the bridge: the agent's only MCP server.
			if (run.outputs.tools.length || run.mcp) {
				bridge = await startBridge(run.outputs.tools, temp, run.mcp);
				state.mcpUnavailable = bridge.unavailable;
			}
			const {
				modelHosts = [],
				instructionsGiven = false,
				priced: known = true,
				afterSession,
				...command
			} = prepare(withSkillsIn(temp, run), temp);
			priced = known;
			agent = await start(
				sandbox ? await sandboxedAcp(command, run, temp, modelHosts) : command,
			);
			const api = agent.connection.agent;
			const init = await api.request("initialize", {
				protocolVersion: PROTOCOL_VERSION,
				// The engine reads and writes no file and runs no command for the agent.
				clientCapabilities: {
					fs: { readTextFile: false, writeTextFile: false },
					terminal: false,
				},
				clientInfo: { name: "openfabriq", version: "1" },
			});
			const systemPrompt =
				!instructionsGiven &&
				!!init.agentCapabilities?.sessionCapabilities?.systemPrompt;
			const mcpServers: McpServer[] = bridge
				? [
						{
							name: BRIDGE_SERVER,
							command: bridge.stdio.command,
							args: bridge.stdio.args,
							env: Object.entries(bridge.stdio.env).map(([name, value]) => ({
								name,
								value,
							})),
						},
					]
				: [];
			const session = await api.request("session/new", {
				cwd: run.cwd,
				mcpServers,
				...(systemPrompt
					? {
							systemPrompt: {
								mode: "append",
								content: [text(run.instructions)],
							},
						}
					: {}),
			});
			sessionId = session.sessionId;
			const option = modelOption(session.configOptions, run.model);
			if (option && "refused" in option) throw new Error(option.refused);
			if (option)
				await api.request("session/set_config_option", {
					sessionId,
					configId: option.configId,
					value: run.model,
				});
			state.model = run.model;
			// Without a system prompt of its own, the agent reads its instructions first in the prompt.
			afterSession?.();
			let prompt =
				systemPrompt || instructionsGiven
					? [text(run.prompt)]
					: [text(run.instructions), text(run.prompt)];
			for (let round = 0; ; round++) {
				const { stopReason } = await api.request("session/prompt", {
					sessionId,
					prompt,
				});
				state.turns++;
				if (state.limit) break;
				const failure = stopFailure(stopReason);
				if (failure) state.failure = failure;
				if (failure || !run.stop) break;
				const reason = await run.stop.check();
				if (reason === undefined) break;
				if (round + 1 >= MAX_STOP_ROUNDS) {
					state.failure = `sent back to work ${MAX_STOP_ROUNDS} times at the stop, last because: ${reason}`;
					break;
				}
				prompt = [text(reason)];
			}
		} catch (error) {
			if (!state.limit) state.error = error;
		} finally {
			for (const t of timers) clearTimeout(t);
			agent?.kill("SIGKILL");
			await agent?.exited;
			await bridge?.close();
			// What the agent started and detached from its process, working in the temp folder: it
			// would outlive the run. The workspace stops those in the worktree when it is released.
			// shortcut: one that changed its working folder elsewhere survives, in its sandbox; the
			// environment would mark it, but macOS shows no other process's environment (measured).
			await stopProcessesIn(temp);
			await rm(temp, { recursive: true, force: true });
		}
		return acpResult(run, state);
	};
}
