import {
	type ContentBlock,
	type McpServer,
	PROTOCOL_VERSION,
} from "@agentclientprotocol/sdk";
import {
	BRIDGE_SERVER,
	type Bridge,
	startBridge,
} from "../mcp-bridge/server.js";
import type { AgentLauncher, AgentRun } from "../port.js";
import { type AcpCommand, startAcp } from "./client.js";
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

/** A launcher for an ACP runtime: `command` starts its agent for a run. */
export function acpAgent(
	command: (run: AgentRun) => AcpCommand,
	graceMs = GRACE_MS,
): AgentLauncher {
	return async (run) => {
		const state: AcpRunState = { reachedModel: false, turns: 0 };
		let sessionId: string | undefined;
		const agent = startAcp(command(run), run.transcript, {
			onUpdate: ({ update }) => {
				if (fromModel(update)) state.reachedModel = true;
				const step = toolStep(update);
				if (step) run.onStep?.(step);
				if (toolEnded(update)) run.stop?.afterTool();
				const cost = sessionCost(update);
				if (cost === undefined) return;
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
				void agent.connection.agent
					.notify("session/cancel", { sessionId })
					.catch(() => {});
			timers.push(
				setTimeout(() => agent.kill("SIGTERM"), graceMs),
				setTimeout(() => agent.kill("SIGKILL"), 2 * graceMs),
			);
		};
		timers.push(
			setTimeout(() => {
				state.limit ??= "time";
				stop();
			}, run.timeoutMs),
		);
		try {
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
				!!init.agentCapabilities?.sessionCapabilities?.systemPrompt;
			// The engine's tools and the factory's, through the bridge: the agent's only MCP server.
			if (run.outputs.tools.length || run.mcp) {
				bridge = await startBridge(run.outputs.tools, run.mcp);
				state.mcpUnavailable = bridge.unavailable;
			}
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
			let prompt = systemPrompt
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
			agent.kill("SIGKILL");
			await agent.exited;
			await bridge?.close();
		}
		return acpResult(run, state);
	};
}
