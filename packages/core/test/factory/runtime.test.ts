import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadFactory } from "../../src/factory/load.js";
import {
	agentModel,
	agentRuntime,
	followedPlace,
	runtimePlaces,
} from "../../src/factory/runtime.js";
import type { FactoryFiles } from "../../src/factory/types.js";
import { ROOT, readFolder } from "../helpers.js";

const FACTORY = "name: F\nrepository: acme/app\nmaintainers: [alice]\n";

const files = (
	yaml: string,
	agent = "",
	extra: FactoryFiles = {},
): FactoryFiles => ({
	"factory.yaml": `${FACTORY}${yaml}`,
	"agents/worker/agent.md": `---\ndescription: Does things\n${agent}---\nDo things.\n`,
	"automations/run/automation.md":
		"---\nwhen: issue.opened\nagent: worker\n---\nGo.\n",
	...extra,
});

const messages = (f: FactoryFiles) =>
	loadFactory(f).problems.map((p) => `${p.file}: ${p.message}`);

describe("runtime", () => {
	it("is Claude Code with sonnet when factory.yaml names none", () => {
		const { factory, problems } = loadFactory(files(""));
		expect(problems).toEqual([]);
		expect(factory?.runtime).toBeUndefined();
		expect(factory?.model).toBe("sonnet");
		const worker = factory?.agents.worker;
		if (!factory || !worker) throw new Error("no factory");
		expect(agentRuntime(worker, factory)).toBe("claude-code");
		expect(agentModel(worker, factory)).toBe("sonnet");
	});

	it("runs every agent on OpenCode with a provider's model", () => {
		const { factory, problems } = loadFactory(
			files("runtime: opencode\nmodel: mistral/mistral-large-latest\n"),
		);
		expect(problems).toEqual([]);
		const worker = factory?.agents.worker;
		if (!factory || !worker) throw new Error("no factory");
		expect(agentRuntime(worker, factory)).toBe("opencode");
		expect(agentModel(worker, factory)).toBe("mistral/mistral-large-latest");
	});

	it("refuses an unknown runtime, with the closest one", () => {
		expect(messages(files("runtime: opncode\nmodel: mistral/m\n"))).toEqual([
			'factory.yaml: unknown runtime "opncode". Did you mean "opencode"?',
		]);
	});

	it("needs a model on OpenCode, and refuses a Claude Code model there", () => {
		expect(messages(files("runtime: opencode\n"))).toEqual([
			"factory.yaml: runtime opencode has no default model: name one, like model: mistral/mistral-large-latest",
		]);
		expect(messages(files("runtime: opencode\nmodel: sonnet\n"))).toEqual([
			'factory.yaml: model "sonnet" is not a model of opencode, which names a provider and its model, like mistral/mistral-large-latest',
		]);
	});

	it("refuses a provider's model on Claude Code, but not a Bedrock ARN", () => {
		expect(messages(files("model: mistral/mistral-large-latest\n"))).toEqual([
			'factory.yaml: model "mistral/mistral-large-latest" is not a model of claude-code, which runs Claude models like sonnet: add runtime: opencode to run it there',
		]);
		expect(
			messages(files("", "runtime: claude-code\nmodel: openai/gpt-5\n")),
		).toEqual([
			'agents/worker/agent.md: model "openai/gpt-5" is not a model of claude-code, which runs Claude models like sonnet: add runtime: opencode to run it there',
		]);
		expect(
			messages(
				files(
					"model: arn:aws:bedrock:us-east-1:123456789012:inference-profile/claude\n",
				),
			),
		).toEqual([]);
	});

	it("lets an agent run on another runtime than the factory's", () => {
		const { factory, problems } = loadFactory(
			files("", "runtime: opencode\nmodel: mistral/mistral-small-latest\n"),
		);
		expect(problems).toEqual([]);
		const worker = factory?.agents.worker;
		if (!factory || !worker) throw new Error("no factory");
		expect(worker.runtime).toBe("opencode");
		expect(agentModel(worker, factory)).toBe("mistral/mistral-small-latest");
	});

	it("does not give the factory's model to an agent on another runtime", () => {
		expect(messages(files("", "runtime: opencode\n"))).toEqual([
			"agents/worker/agent.md: runtime opencode has no default model: name one, like model: mistral/mistral-large-latest",
		]);
		// Back on Claude Code, an agent of an OpenCode factory gets Claude Code's default.
		const { factory, problems } = loadFactory(
			files(
				"runtime: opencode\nmodel: mistral/mistral-large-latest\n",
				"runtime: claude-code\n",
			),
		);
		expect(problems).toEqual([]);
		const worker = factory?.agents.worker;
		if (!factory || !worker) throw new Error("no factory");
		expect(agentModel(worker, factory)).toBe("sonnet");
	});

	it("runs a reviewer on the runtime of the agent it reviews, unless it names its own", () => {
		const reviewed = (reviewer: string) =>
			files("", "runtime: opencode\nmodel: mistral/mistral-large-latest\n", {
				"agents/reviewer/agent.md": `---\ndescription: Reviews\n${reviewer}---\nReview.\n`,
				"automations/run/automation.md":
					"---\nwhen: issue.opened\nagent: worker\nreviewed_by: reviewer\ncan: [create_pull_request]\n---\nGo.\n",
			});
		expect(messages(reviewed(""))).toEqual([
			'automations/run/automation.md: reviewed_by: agent "reviewer" runs on opencode, like the agent it reviews, and opencode has no default model: give the reviewer one, like model: mistral/mistral-large-latest',
		]);
		const { factory, problems } = loadFactory(
			reviewed("model: mistral/mistral-large-latest\n"),
		);
		expect(problems).toEqual([]);
		const [worker, reviewer] = [
			factory?.agents.worker,
			factory?.agents.reviewer,
		];
		if (!factory || !worker || !reviewer) throw new Error("no factory");
		expect(agentRuntime(reviewer, factory, worker)).toBe("opencode");
		expect(agentModel(reviewer, factory, worker)).toBe(
			"mistral/mistral-large-latest",
		);
		expect(
			messages(reviewed("runtime: claude-code\n")).filter((m) =>
				m.includes("reviewer"),
			),
		).toEqual([]);
	});

	it("loads a factory on two runtimes, its reviewer following the agent it reviews", () => {
		const { factory, problems } = loadFactory(
			readFolder(join(ROOT, "fixtures/valid/runtimes/openfabriq")),
		);
		expect(problems).toEqual([]);
		if (!factory) throw new Error("no factory");
		expect(runtimePlaces(factory)).toEqual([
			{ runtime: "claude-code", model: "sonnet" },
			{ runtime: "opencode", model: "mistral/mistral-large-latest" },
			{ runtime: "claude-code", model: "sonnet" },
			{ runtime: "opencode", model: "openai/gpt-5" },
		]);
	});

	it("refuses a provider's model on an agent that names no runtime, where the factory runs on Claude Code", () => {
		expect(messages(files("", "model: mistral/m\n"))).toEqual([
			'agents/worker/agent.md: model "mistral/m" is not a model of claude-code, which runs Claude models like sonnet: add runtime: opencode to run it there',
		]);
	});

	it("checks a reviewer that names no runtime where it runs, not on the factory's runtime", () => {
		const reviewing = {
			"agents/critic/agent.md":
				"---\ndescription: Reviews\ntools: [read]\nmodel: sonnet\n---\nReview.\n",
			"automations/run/automation.md":
				"---\nwhen: issue.opened\nagent: worker\nreviewed_by: critic\ncan: [create_pull_request]\n---\nGo.\n",
		};
		expect(
			messages(
				files(
					"runtime: opencode\nmodel: mistral/m\n",
					"runtime: claude-code\n",
					reviewing,
				),
			),
		).toEqual([]);
	});

	it("checks a reviewer's model on the factory's runtime, where it reviews an agent that runs there", () => {
		const critic = (factory: string, agent: string, reviewer: string) =>
			files(factory, agent, {
				"agents/critic/agent.md": `---\ndescription: Reviews\ntools: [read]\n${reviewer}---\nReview.\n`,
				"automations/run/automation.md":
					"---\nwhen: issue.opened\nagent: worker\nreviewed_by: critic\ncan: [create_pull_request]\n---\nGo.\n",
			});
		expect(messages(critic("", "", "model: mistral/m\n"))).toEqual([
			'agents/critic/agent.md: model "mistral/m" is not a model of claude-code, which runs Claude models like sonnet: add runtime: opencode to run it there',
		]);
		expect(
			messages(
				critic("runtime: opencode\nmodel: mistral/m\n", "", "model: sonnet\n"),
			),
		).toEqual([
			'agents/critic/agent.md: model "sonnet" is not a model of opencode, which names a provider and its model, like mistral/mistral-large-latest',
		]);
	});

	it("places a reviewer that only follows where it runs, in plan and runtimePlaces", () => {
		const { factory } = loadFactory(
			files("runtime: opencode\nmodel: mistral/m\n", "runtime: claude-code\n", {
				"agents/critic/agent.md":
					"---\ndescription: Reviews\ntools: [read]\nmodel: sonnet\n---\nReview.\n",
				"automations/run/automation.md":
					"---\nwhen: issue.opened\nagent: worker\nreviewed_by: critic\ncan: [create_pull_request]\n---\nGo.\n",
			}),
		);
		if (!factory) throw new Error("no factory");
		expect(followedPlace(factory, "critic")).toEqual({
			runtime: "claude-code",
			model: "sonnet",
		});
		expect(followedPlace(factory, "worker")).toBeUndefined();
		expect(runtimePlaces(factory)).not.toContainEqual({
			runtime: "opencode",
			model: "sonnet",
		});
	});

	it("says each wrong runtime and model of a factory", () => {
		expect(
			messages(readFolder(join(ROOT, "fixtures/invalid/runtimes/openfabriq"))),
		).toEqual([
			'factory.yaml: unknown runtime "opncode". Did you mean "opencode"?',
			"agents/coder/agent.md: runtime opencode has no default model: name one, like model: mistral/mistral-large-latest",
			'agents/writer/agent.md: model "mistral/mistral-large-latest" is not a model of claude-code, which runs Claude models like sonnet: add runtime: opencode to run it there',
		]);
	});
});
