import type { RunRecord } from "../../lib/types.js";

/** What ran the agent: known once it started; a run recorded before runtimes existed ran on Claude Code. */
export const runtimeOf = (run: RunRecord): string | undefined =>
	run.runtime ?? (run.model ? "claude-code" : undefined);
