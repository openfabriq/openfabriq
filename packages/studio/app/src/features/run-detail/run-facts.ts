import type { RunRecord } from "../../lib/types.js";

/** What ran the agent: known once it started; a run recorded before runtimes existed ran on Claude Code. */
export const runtimeOf = (run: RunRecord): string | undefined =>
	run.runtime ?? (run.model ? "claude-code" : undefined);

const VIA = {
	cli: "with openfabriq run",
	mcp: "over MCP",
	studio: "from the studio",
} as const;

/** What a manual run says of itself: how it was asked, when its record knows. */
export const manualRun = (run: RunRecord): string =>
	run.via ? `manual run ${VIA[run.via]}` : "manual run";
