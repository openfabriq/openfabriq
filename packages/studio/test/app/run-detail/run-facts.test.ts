import { expect, it } from "vitest";
import { runtimeOf } from "../../../app/src/features/run-detail/run-facts.js";
import type { RunRecord } from "../../../app/src/lib/types.js";

const run = (over: Partial<RunRecord>) => over as RunRecord;

it("says what ran the agent: the run's runtime, Claude Code for a run from before runtimes, none before it started", () => {
	expect(runtimeOf(run({ runtime: "opencode", model: "mistral/m" }))).toBe(
		"opencode",
	);
	expect(runtimeOf(run({ model: "sonnet" }))).toBe("claude-code");
	expect(runtimeOf(run({}))).toBeUndefined();
});
