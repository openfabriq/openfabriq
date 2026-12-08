import type {
	SessionConfigOption,
	SessionUpdate,
	StopReason,
	ToolCallContent,
} from "@agentclientprotocol/sdk";
import {
	describeTool,
	OUTPUT_TOOL_PREFIX,
	type ToolSummary,
} from "@openfabriq/core";
import { errorText } from "../../files.js";
import { BRIDGE_SERVER } from "../mcp-bridge/server.js";
import {
	type AgentResult,
	type AgentRun,
	costLimitReason,
	timeLimitReason,
} from "../port.js";

// What an ACP agent says during a run, read by pure functions: its tool calls, its cost, how a turn
// ended, and the run's result.

/** A tool of the bridge by its own name: a runtime names an MCP server's tools its way (OpenCode: openfabriq_add_comment). */
export const unbridged = (name: string) =>
	name.startsWith(`${BRIDGE_SERVER}_`)
		? name.slice(BRIDGE_SERVER.length + 1)
		: undefined;

/**
 * A tool call's name as the engine knows it: an engine's tool of the bridge by the name of an output,
 * a factory server's tool (<server>__<tool> on the bridge) by its server's, as on Claude Code.
 */
export function toolName(
	update: Extract<
		SessionUpdate,
		{ sessionUpdate: "tool_call" | "tool_call_update" }
	>,
): string | undefined {
	const name = update.name ?? update.title;
	if (!name) return undefined;
	const bridged = unbridged(name);
	if (bridged === undefined) return name;
	return bridged.includes("__")
		? `mcp__${bridged}`
		: OUTPUT_TOOL_PREFIX + bridged;
}

/** A tool call's output as text: its text blocks and the files it edited, else its raw output. */
export function resultText(
	content: ToolCallContent[] | null | undefined,
	raw: unknown,
): string {
	const texts = (content ?? []).flatMap((c) =>
		c.type === "content" && c.content.type === "text"
			? [c.content.text]
			: c.type === "diff"
				? [`edited ${c.path}`]
				: [],
	);
	if (texts.length) return texts.join("\n");
	if (raw === undefined || raw === null) return "";
	return typeof raw === "string" ? raw : JSON.stringify(raw);
}

/** A tool call the agent starts, named for onStep. */
export function toolStep(update: SessionUpdate): ToolSummary | undefined {
	if (update.sessionUpdate !== "tool_call") return undefined;
	return describeTool(toolName(update) ?? "", update.rawInput);
}

/** A tool call that ended, done or failed: the code may have changed since a passing stop. */
export const toolEnded = (update: SessionUpdate) =>
	(update.sessionUpdate === "tool_call" ||
		update.sessionUpdate === "tool_call_update") &&
	(update.status === "completed" || update.status === "failed");

/** Whether the model answered: a session that did spent money, even without a cost. */
export const fromModel = (update: SessionUpdate) =>
	update.sessionUpdate === "agent_message_chunk" ||
	update.sessionUpdate === "agent_thought_chunk" ||
	update.sessionUpdate === "tool_call";

/**
 * The session's cost so far, in USD: a cost in another unit is not one the budget can count, and
 * zero is a model without a price in the runtime's catalog, not a free one.
 */
export function sessionCost(update: SessionUpdate): number | undefined {
	if (update.sessionUpdate !== "usage_update" || !update.cost?.amount)
		return undefined;
	return update.cost.currency === "USD" ? update.cost.amount : undefined;
}

/** A turn's tokens, when the agent says them: a field of ACP's unstable schema, which OpenCode fills. */
export function turnTokens(response: object): {
	input: number;
	output: number;
} {
	const usage = (
		response as {
			usage?: { inputTokens?: number; outputTokens?: number } | null;
		}
	).usage;
	return { input: usage?.inputTokens ?? 0, output: usage?.outputTokens ?? 0 };
}

/** Why a turn that ended otherwise than by the agent finishing fails the run. */
export function stopFailure(reason: StopReason): string | undefined {
	switch (reason) {
		case "end_turn":
			return undefined;
		case "max_tokens":
			return "the model reached its output limit (max_tokens)";
		case "max_turn_requests":
			return "the agent reached the runtime's limit of steps (max_turn_requests)";
		case "refusal":
			return "the model refused to go on";
		case "cancelled":
			return "the runtime cancelled the turn";
		default:
			return `the turn ended: ${String(reason)}`;
	}
}

/**
 * The session option that chooses the model, and whether it offers `model`. No option: the
 * runtime's profile chose the model already.
 */
export function modelOption(
	options: SessionConfigOption[] | null | undefined,
	model: string,
): { configId: string } | { refused: string } | undefined {
	const option = (options ?? []).find(
		(o) => o.category === "model" || o.id === "model",
	);
	if (option?.type !== "select") return undefined;
	const values = option.options.flatMap((o) =>
		"group" in o ? o.options.map((v) => v.value) : [o.value],
	);
	return values.includes(model)
		? { configId: option.id }
		: {
				refused: `model ${model} is not one the runtime offers${values.length ? `: it offers ${values.slice(0, 20).join(", ")}${values.length > 20 ? "…" : ""}` : ""}`,
			};
}

/** What happened during a run on ACP, as the run loop notes it. */
export interface AcpRunState {
	/** The session's cost, as the agent last said it: undefined when it never did. */
	costUsd?: number;
	/** The model answered at least once. */
	reachedModel: boolean;
	/** session/prompt requests sent: the first, then one per return to work at the stop. */
	turns: number;
	/** The tokens of the turns that said theirs. */
	tokens: { input: number; output: number };
	model?: string;
	/** Which limit the engine stopped the run at. */
	limit?: "time" | "budget";
	/** Why the run failed otherwise. */
	failure?: string;
	error?: unknown;
	/** What the MCP bridge could not offer. */
	mcpUnavailable?: string[];
}

/** How the run went. The cost is the agent's; stopped without one, a run that reached the model counts its whole budget. */
export function acpResult(
	run: Pick<AgentRun, "budgetUsd" | "timeoutMs">,
	state: AcpRunState,
): AgentResult {
	const reason =
		state.limit === "time"
			? timeLimitReason(run.timeoutMs)
			: state.limit === "budget"
				? costLimitReason(run.budgetUsd)
				: (state.failure ??
					(state.error === undefined ? undefined : errorText(state.error)));
	return {
		status: reason === undefined ? "succeeded" : "failed",
		...(reason === undefined ? {} : { reason }),
		costUsd: state.costUsd ?? (state.reachedModel ? run.budgetUsd : 0),
		// An ACP agent prices its own turns; one that never did counted its whole budget.
		...(state.costUsd !== undefined
			? { costBasis: "estimate" as const }
			: state.reachedModel
				? { costBasis: "budget" as const }
				: {}),
		turns: state.turns,
		tokens: state.tokens,
		...(state.model ? { model: state.model } : {}),
		...(state.mcpUnavailable?.length
			? { mcpUnavailable: state.mcpUnavailable }
			: {}),
	};
}
