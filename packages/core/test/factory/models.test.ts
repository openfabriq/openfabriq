import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadFactory } from "../../src/factory/load.js";
import { MODEL_CATALOG } from "../../src/factory/model-catalog.js";
import { modelProvider } from "../../src/factory/models.js";
import { ROOT, readFolder } from "../helpers.js";

const errors = (fixture: string) =>
	loadFactory(readFolder(join(ROOT, "fixtures", fixture, "openfabriq")))
		.problems.filter((p) => p.level === "error")
		.map((p) => `${p.file}: ${p.message}`);

describe("a model outside Claude Code", () => {
	it("names its provider before the first slash, and Claude Code has none", () => {
		expect(modelProvider("sonnet")).toBeUndefined();
		expect(modelProvider("claude-sonnet-5-5")).toBeUndefined();
		expect(modelProvider("openai-codex/gpt-6-luna")).toEqual({
			provider: "openai-codex",
			id: "gpt-6-luna",
		});
		// OpenRouter's models have a slash of their own.
		expect(modelProvider("openrouter/anthropic/claude-sonnet-5")).toEqual({
			provider: "openrouter",
			id: "anthropic/claude-sonnet-5",
		});
	});

	it("is read for one agent while the others keep Claude Code", () => {
		const { factory, problems } = loadFactory(
			readFolder(join(ROOT, "fixtures/valid/models/openfabriq")),
		);
		expect(problems).toEqual([]);
		expect(factory?.model).toBe("sonnet");
		expect(factory?.agents.coder?.model).toBe("openai-codex/gpt-6-luna");
		expect(factory?.agents.reviewer?.model).toBeUndefined();
	});

	it("knows the providers and models of Pi's catalog", () => {
		expect(MODEL_CATALOG["openai-codex"]).toContain("gpt-6-luna");
		expect(MODEL_CATALOG["claude-code"]).toBeUndefined();
	});

	it("refuses an unknown provider, a model off its catalog, claude-code, and what Pi cannot run yet", () => {
		expect(errors("invalid/models")).toEqual([
			"factory.yaml: model: openai-codex/gpt-6-luna is outside Claude Code, and the wiki's agent, which takes factory.yaml's model, uses skills such a model cannot open yet. Keep a Claude Code model here and set openai-codex/gpt-6-luna in the agents that use it, or remove wiki from factory.yaml",
			"agents/claude/agent.md: model: claude-code/claude-sonnet-5-5: Claude Code needs no provider. Write the model alone, like claude-sonnet-5-5 or sonnet",
			'agents/missing/agent.md: model: openai has no model "gpt-7". Did you mean "gpt-4"?',
			"agents/skilled/agent.md: skills: this agent has style, and its model, openai-codex/gpt-6-luna, is outside Claude Code: such a model cannot open skills yet. Move the skills away, or give the agent a Claude Code model, like sonnet",
			"agents/tracker/agent.md: mcp: its model, openai-codex/gpt-6-luna, is outside Claude Code, and the factory's MCP servers are not offered to such a model yet. Remove mcp, or give the agent a Claude Code model, like sonnet",
			'agents/typo/agent.md: model: unknown provider "opnai" in opnai/gpt-6-luna. Did you mean "openai"?',
		]);
	});
});
