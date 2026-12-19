import { expect, it } from "vitest";
import {
	manualRun,
	runtimeOf,
} from "../../../app/src/features/run-detail/run-facts.js";
import type { RunRecord } from "../../../app/src/lib/types.js";

const run = (over: Partial<RunRecord>) => over as RunRecord;

it("says what ran the agent: the run's runtime, Claude Code for a run from before runtimes, none before it started", () => {
	expect(runtimeOf(run({ runtime: "opencode", model: "mistral/m" }))).toBe(
		"opencode",
	);
	expect(runtimeOf(run({ model: "sonnet" }))).toBe("claude-code");
	expect(runtimeOf(run({}))).toBeUndefined();
});

it("says how a manual run was asked, and nothing for one recorded before", () => {
	expect(manualRun(run({ manual: "octocat", via: "mcp" }))).toBe(
		"manual run over MCP",
	);
	expect(manualRun(run({ manual: "Ada", via: "cli" }))).toBe(
		"manual run with openfabriq run",
	);
	expect(manualRun(run({ manual: "studio", via: "studio" }))).toBe(
		"manual run from the studio",
	);
	expect(manualRun(run({ manual: "Ada" }))).toBe("manual run");
});
