import { expect, it } from "vitest";
import type { AgentResult, AgentRun } from "../../src/agent/port.js";
import { launcher } from "../../src/agent/registry.js";

const done = (model: string): AgentResult => ({
	status: "succeeded",
	costUsd: 0,
	turns: 1,
	tokens: { input: 0, output: 0 },
	model,
});

const run = (runtime: AgentRun["runtime"]) => ({ runtime }) as AgentRun;

it("hands each run to the adapter of its runtime, which its result names, and fails a run whose runtime the engine lacks", async () => {
	const launch = launcher([
		{ id: "claude-code", launch: async () => done("claude") },
	]);
	// The result says the runtime that ran it: the journal keeps it, the studio reads its cost by it.
	expect(await launch(run("claude-code"))).toMatchObject({
		model: "claude",
		runtime: "claude-code",
	});
	expect(await launch(run("opencode"))).toMatchObject({
		status: "failed",
		reason:
			"runtime opencode is not available on this engine: it runs claude-code",
		costUsd: 0,
	});
});
