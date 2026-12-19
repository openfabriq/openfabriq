import type { Network, Runtime, Tool, ToolSummary } from "@openfabriq/core";
import type { z } from "zod";
import type { AgentMcp } from "./mcp.js";
import type { Proposal, Verdict } from "./proposals.js";

// The engine's port to an agent engine: what a run gives it and what it says back. Nothing here
// belongs to one engine: an adapter (claude.ts) turns the tools and the stop into its own, and the
// registry (registry.ts) hands each run to the adapter of its runtime.

/** What an engine tool answers the agent. */
export interface ToolAnswer {
	text: string;
	/** The call failed: the agent is told so. */
	isError?: boolean;
}

/** A run that never reached its runtime, for `reason`. */
export const refusedRun = (reason: string): AgentResult => ({
	status: "failed",
	reason,
	costUsd: 0,
	turns: 0,
	tokens: { input: 0, output: 0 },
});

/** Why a run stopped at a limit: the studio's advice reads the key in brackets. */
export const timeLimitReason = (timeoutMs: number) =>
	`stopped after ${Math.round(timeoutMs / 60000)} minutes (minutes_per_run)`;
export const costLimitReason = (budgetUsd: number) =>
	`stopped at the cost limit of ${budgetUsd} USD (usd_per_run)`;

/** A tool's answer that says the call failed. */
export const failed = (text: string): ToolAnswer => ({ text, isError: true });

/** An engine tool's answer as an MCP tool's result. */
export const toolResult = ({ text, isError }: ToolAnswer) => ({
	content: [{ type: "text" as const, text }],
	...(isError ? { isError: true } : {}),
});

/** One of the engine's tools for a run: an output, run_command, commit, or the reviewer's verdict. */
export interface EngineTool<Shape extends z.ZodRawShape = z.ZodRawShape> {
	name: string;
	description: string;
	/** Its arguments, checked before `run` sees them. */
	schema: Shape;
	run: (args: z.infer<z.ZodObject<Shape>>) => Promise<ToolAnswer>;
}

/** An engine tool, typed by its schema where it is written and by any schema where it is served. */
export const engineTool = <Shape extends z.ZodRawShape>(
	tool: EngineTool<Shape>,
): EngineTool => tool as unknown as EngineTool;

/** The factory's harness at the agent's stop. */
export interface Stop {
	/** The agent wants to finish: undefined lets it, a reason sends it back to work with that reason. */
	check: () => Promise<string | undefined>;
	/**
	 * After every tool call, by every adapter: the code may have changed since a passing stop, and the
	 * engine then runs the checks again before code leaves. An agent engine that cannot report its tool
	 * calls cannot run a factory with checks.
	 */
	afterTool: () => void;
	/** How long `check` may take, in seconds: a review runs in it. */
	timeoutSeconds?: number;
}

/**
 * One agent's run. The guard is data an adapter enforces its own way, and never loosens: the file
 * tools stay in `cwd` (and read `skills`), the shell and web tool reach `network` only.
 */
export interface AgentRun {
	/** What runs the agent: the factory's, the agent's own, or the reviewed agent's for a reviewer. */
	runtime: Runtime;
	prompt: string;
	instructions: string;
	/** The worktree: the only folder its file tools reach. */
	cwd: string;
	model: string;
	tools: Tool[];
	/** What its shell and web tool reach. */
	network: Network;
	/** Told the sites the network refused the web tool. */
	onRefused?: (sites: string[]) => void;
	/**
	 * The engine's tools for the run: the outputs `can` allows, then run_command, commit or the
	 * reviewer's verdict. `propose` is what the outputs call; a fake launcher, in the tests, calls it
	 * directly, as the agent would through a tool.
	 */
	outputs: {
		tools: EngineTool[];
		propose: (p: Proposal) => void;
		/** A reviewer's verdict tool calls it (reviewed_by); a fake reviewer, in the tests, calls it directly. */
		review?: (verdict: Verdict) => void;
	};
	/** The folder of the factory's skills for this agent, `skills/<name>/SKILL.md`, which its file tools also read. */
	skills?: string;
	/** The factory's MCP servers this agent names, and the tools it may call. */
	mcp?: AgentMcp;
	/** The factory's harness: the checks at the agent's stop. */
	stop?: Stop;
	budgetUsd: number;
	timeoutMs: number;
	/** The agent's environment: credential-free, with the factory's env and never its secrets. */
	env: Record<string, string>;
	transcript: string;
	/** Each tool call of the agent, as it comes: a delegated Linear run shows them. */
	onStep?(step: ToolSummary): void;
}

export interface AgentResult {
	status: "succeeded" | "failed";
	reason?: string;
	costUsd: number;
	turns: number;
	tokens: { input: number; output: number };
	model?: string;
	/** The runtime that ran it: the launcher says it. */
	runtime?: Runtime;
	/** How the cost is known: absent, measured; "estimate", the runtime's own at the list price; "budget", unknown, counted as the whole usd_per_run. */
	costBasis?: "estimate" | "budget";
	/** Listed MCP tools and servers the agent engine could not offer: the run went on without them. */
	mcpUnavailable?: string[];
}

export type AgentLauncher = (run: AgentRun) => Promise<AgentResult>;

/** An agent engine the engine can hand a run to. */
export interface AgentRuntime {
	id: Runtime;
	launch: AgentLauncher;
}
