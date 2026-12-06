import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadFactory } from "../../src/factory/load.js";
import { MODEL_CATALOG } from "../../src/factory/model-catalog.js";
import { modelProvider, modelUsers } from "../../src/factory/models.js";
import { ROOT, readFolder } from "../helpers.js";

const errors = (fixture: string) =>
	loadFactory(readFolder(join(ROOT, "fixtures", fixture, "openfabriq")))
		.problems.filter((p) => p.level === "error")
		.map((p) => `${p.file}: ${p.message}`);

describe("a model with a provider", () => {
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

	it("refuses an unknown provider, a model off its catalog, claude-code, and what Pi cannot offer yet", () => {
		expect(errors("invalid/models")).toEqual([
			"factory.yaml: model: openai-codex/gpt-6-luna runs through Pi, and the wiki's agent, which takes factory.yaml's model, uses skills Pi cannot open yet. Keep a model without a provider here and set openai-codex/gpt-6-luna in the agents that use it, or remove wiki from factory.yaml",
			"agents/browser/agent.md: tools: its model, openai-codex/gpt-6-luna, runs through Pi, which has no web tool yet. Remove web, or give the agent a model without a provider, like sonnet",
			"agents/claude/agent.md: model: claude-code/claude-sonnet-5-5: Claude Code's models are written without a provider, like claude-sonnet-5-5 or sonnet",
			'agents/missing/agent.md: model: openai has no model "gpt-7". Did you mean "gpt-4"?',
			"agents/skilled/agent.md: skills: this agent has style, and its model, openai-codex/gpt-6-luna, runs through Pi, which cannot open skills yet. Move the skills away, or give the agent a model without a provider, like sonnet",
			"agents/tracker/agent.md: mcp: its model, openai-codex/gpt-6-luna, runs through Pi, which cannot reach the factory's MCP servers yet. Remove mcp, or give the agent a model without a provider, like sonnet",
			'agents/typo/agent.md: model: unknown provider "opnai" in opnai/gpt-6-luna. Did you mean "openai"?',
		]);
	});
});

it("lists what runs on each provider the factory reaches: the chat, then the agents by their own model or the default", () => {
	const quickstart = readFolder(
		join(ROOT, "examples/01-quickstart/openfabriq"),
	);
	const on = (yaml: string) => {
		const { factory } = loadFactory({ ...quickstart, "factory.yaml": yaml });
		if (!factory) throw new Error("the example no longer loads");
		return modelUsers(factory);
	};
	const yaml = quickstart["factory.yaml"] as string;
	expect(on(yaml)).toEqual({ "Claude Code": ["the chat", "implementer"] });
	expect(
		on(yaml.replace(/^model: .*$/m, "model: openai-codex/gpt-6-luna")),
	).toEqual({ "openai-codex": ["the chat", "implementer"] });
});
