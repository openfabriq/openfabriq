import { appendFileSync, cpSync } from "node:fs";
import { join } from "node:path";
import { startBridge } from "../mcp-bridge/server.js";
import type { AgentLauncher, AgentRun } from "../port.js";
import { runTemp } from "../sandbox.js";
import { startAcp } from "./client.js";
import {
	type AcpRunState,
	acpResult,
	fromModel,
	sessionCost,
	stopFailure,
	toolEnded,
	toolStep,
	turnTokens,
} from "./events.js";
import { permissionAnswer } from "./permissions.js";
import { sandboxedAcp } from "./sandbox.js";
import {
	type AcpStart,
	acpHold,
	chooseModel,
	GRACE_MS,
	notACommand,
	openSession,
	text,
} from "./session.js";
import { acpTranscript } from "./transcript.js";

// A run on an ACP agent: one session, the run's prompt, then the factory's checks at each stop,
// within the run's time and budget.

/**
 * How many times the stop may send the agent back to work in one run.
 * shortcut: a fixed bound, as Claude Code has none of its own here; a factory setting if one needs more.
 */
export const MAX_STOP_ROUNDS = 10;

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
		const state: AcpRunState = {
			reachedModel: false,
			turns: 0,
			tokens: { input: 0, output: 0 },
		};
		// A few lines a run: one per message, tool call and stderr chunk, written as they come.
		const file = run.transcript;
		const line = file
			? (entry: object) => {
					try {
						appendFileSync(file, `${JSON.stringify(entry)}\n`);
					} catch {}
				}
			: undefined;
		const transcript = line && acpTranscript(line);
		const temp = runTemp();
		const hold = acpHold(temp, graceMs);
		hold.after(run.timeoutMs, () => {
			state.limit ??= "time";
			hold.stop();
		});
		try {
			const {
				modelHosts = [],
				readable = [],
				instructionsGiven = false,
				priced = true,
				afterSession,
				...command
			} = prepare(withSkillsIn(temp, run), temp);
			// The engine's tools and the factory's, through the bridge: the agent's only MCP server.
			if (run.outputs.tools.length || run.mcp) {
				hold.bridge = await startBridge(run.outputs.tools, temp, run.mcp);
				state.mcpUnavailable = hold.bridge.unavailable;
			}
			hold.agent = startAcp(
				sandbox ? await sandboxedAcp(command, run, temp, modelHosts) : command,
				line,
				{
					onUpdate: ({ update }) => {
						transcript?.update(update);
						if (fromModel(update)) state.reachedModel = true;
						const step = toolStep(update);
						if (step) run.onStep?.(step);
						if (toolEnded(update)) run.stop?.afterTool();
						const cost = sessionCost(update);
						// Unpriced, the run counts its whole budget once the model answered.
						if (cost === undefined || !priced) return;
						// A session's cost only grows: a lower one is not the runtime's (a shell that can
						// trace its runtime, on Linux without Yama, could write one).
						state.costUsd = Math.max(state.costUsd ?? 0, cost);
						// The cost arrives at the end of a turn: the turn that crosses the budget is the last.
						if (cost > run.budgetUsd && !state.limit) {
							state.limit = "budget";
							hold.stop();
						}
					},
					onPermission: (request) =>
						permissionAnswer(request, run.tools, [run.cwd, ...readable]),
				},
			);
			const api = hold.agent.connection.agent;
			const { systemPrompt, params } = await openSession(api, {
				cwd: run.cwd,
				bridge: hold.bridge,
				instructions: run.instructions,
				instructionsGiven,
			});
			const session = await api.request("session/new", params);
			const { sessionId } = session;
			hold.sessionId = sessionId;
			const refused = await chooseModel(
				api,
				sessionId,
				session.configOptions,
				run.model,
			);
			if (refused) throw new Error(refused);
			state.model = run.model;
			// Without a system prompt of its own, the agent reads its instructions first in the prompt.
			afterSession?.();
			let prompt =
				systemPrompt || instructionsGiven
					? [text(run.prompt)]
					: [text(run.instructions), text(run.prompt)];
			for (let round = 0; ; round++) {
				// The time ran out while the runtime started: no prompt, no cost.
				if (state.limit) break;
				const response = await api.request("session/prompt", {
					sessionId,
					prompt: notACommand(prompt),
				});
				const { stopReason } = response;
				state.turns++;
				const tokens = turnTokens(response);
				state.tokens.input += tokens.input;
				state.tokens.output += tokens.output;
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
				transcript?.prompt(reason);
			}
		} catch (error) {
			if (!state.limit) state.error = error;
		} finally {
			await hold.close();
		}
		const result = acpResult(run, state);
		transcript?.end(result);
		return result;
	};
}
