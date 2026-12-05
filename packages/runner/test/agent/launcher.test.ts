import { expect, it, vi } from "vitest";
import { agentLauncher } from "../../src/agent/launcher.js";
import type { AgentResult, AgentRun } from "../../src/agent/port.js";

const result: AgentResult = {
	status: "succeeded",
	costUsd: 0,
	turns: 0,
	tokens: { input: 0, output: 0 },
};

it("runs a model written alone on Claude Code, and one that names a provider on Pi", async () => {
	const claude = vi.fn(async (_run: AgentRun) => result);
	const pi = vi.fn(async (_run: AgentRun) => result);
	const launch = agentLauncher({ claude, pi });
	await launch({ model: "sonnet" } as AgentRun);
	await launch({ model: "claude-sonnet-5-5" } as AgentRun);
	await launch({ model: "openai-codex/gpt-6-luna" } as AgentRun);
	expect(claude.mock.calls.map(([run]) => run.model)).toEqual([
		"sonnet",
		"claude-sonnet-5-5",
	]);
	expect(pi.mock.calls.map(([run]) => run.model)).toEqual([
		"openai-codex/gpt-6-luna",
	]);
});
