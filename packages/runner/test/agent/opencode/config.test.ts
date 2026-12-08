import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
	conventionsFile,
	modelProvider,
	openCodeConfig,
	openCodeEnv,
	repoSkillFolders,
	withoutKeys,
} from "../../../src/agent/opencode/config.js";

const keys = {
	providers: { mistral: { api_key: "m-key" }, openai: { api_key: "o-key" } },
};
const endpoints = {
	endpoints: {
		lab: {
			url: "http://10.0.0.5:8000/v1",
			api_key: "l-key",
			models: ["qwen-coder"],
		},
	},
};

it("calls a model of any provider OpenCode knows with the engine's key, at that provider's host, priced by OpenCode", () => {
	expect(modelProvider("mistral/mistral-large-latest", keys)).toEqual({
		id: "mistral",
		provider: { mistral: { options: { apiKey: "m-key" } } },
		hosts: ["api.mistral.ai"],
		priced: true,
	});
	expect(modelProvider("openai/gpt-4.1", keys)).toMatchObject({
		provider: { openai: { options: { apiKey: "o-key" } } },
		hosts: ["api.openai.com"],
	});
	// A provider of the catalog with its own URL: its host comes from there.
	expect(
		modelProvider("deepseek/deepseek-chat", {
			providers: { deepseek: { api_key: "d" } },
		}),
	).toMatchObject({ hosts: ["api.deepseek.com"] });
});

it("says what is missing for a model: the provider's key, a provider that takes more than a key, a provider OpenCode knows", () => {
	expect(modelProvider("anthropic/claude-sonnet-4-5", keys)).toEqual({
		problem:
			'model anthropic/claude-sonnet-4-5 needs Anthropic, not connected on this engine: run "openfabriq connect provider anthropic"',
	});
	expect(
		(modelProvider("amazon-bedrock/m", keys) as { problem: string }).problem,
	).toMatch(
		/^model amazon-bedrock\/m needs Amazon Bedrock, which takes more than a key/,
	);
	expect(modelProvider("acme/m", keys)).toEqual({
		problem:
			'model acme/m names provider "acme", which OpenCode does not know: connect an OpenAI-compatible endpoint under that name ("openfabriq connect endpoint acme --url <its base URL>"), or name a provider of models.dev',
	});
});

it("calls a model of an OpenAI-compatible endpoint the operator connected, at its host, with no price", () => {
	expect(modelProvider("lab/qwen-coder", endpoints)).toEqual({
		id: "lab",
		provider: {
			lab: {
				npm: "@ai-sdk/openai-compatible",
				name: "lab",
				options: { baseURL: "http://10.0.0.5:8000/v1", apiKey: "l-key" },
				models: {
					"qwen-coder": {
						name: "qwen-coder",
						tool_call: true,
						limit: { context: 128000, output: 16384 },
					},
				},
			},
		},
		hosts: ["10.0.0.5"],
		priced: false,
	});
	expect(modelProvider("lab/other", endpoints)).toEqual({
		problem:
			'model lab/other is not a model of the endpoint lab, which serves: lab/qwen-coder. Run "openfabriq connect endpoint lab --url http://10.0.0.5:8000/v1" again once it serves it',
	});
});

it("generates the only settings OpenCode reads: the agent's tools, the engine's, its skills and instructions, no sharing", () => {
	const config = openCodeConfig({
		model: "mistral/mistral-large-latest",
		provider: { mistral: { options: { apiKey: "m-key" } } },
		providerId: "mistral",
		tools: ["read", "shell"],
		network: ["github.com"],
		instructions: "/t/instructions.md",
		skills: "/s",
	});
	expect(config).toEqual({
		autoupdate: false,
		share: "disabled",
		snapshot: false,
		model: "mistral/mistral-large-latest",
		small_model: "mistral/mistral-large-latest",
		enabled_providers: ["mistral"],
		provider: { mistral: { options: { apiKey: "m-key" } } },
		permission: {
			"*": "deny",
			// They follow a link out of the project: the engine answers each by its paths.
			read: "ask",
			glob: "ask",
			grep: "ask",
			list: "ask",
			bash: "allow",
			skill: "allow",
			"openfabriq_*": "allow",
			external_directory: "deny",
		},
		instructions: ["/t/instructions.md"],
		skills: { paths: ["/s/skills"] },
		// A turn's spending, bounded before OpenCode tells its cost.
		agent: { build: { steps: 200 } },
		lsp: false,
		formatter: false,
	});
});

it("opens web search only with any network, and edits with the edit tool", () => {
	const permission = (tools: ("edit" | "web")[], network: "any" | string[]) =>
		openCodeConfig({
			model: "m/m",
			provider: {},
			providerId: "m",
			tools,
			network,
			instructions: "/i",
		}).permission;
	expect(permission(["edit"], [])).toMatchObject({ edit: "allow" });
	expect(permission(["web"], ["github.com"])).toMatchObject({
		webfetch: "allow",
	});
	expect(permission(["web"], ["github.com"])).not.toHaveProperty("websearch");
	expect(permission(["web"], "any")).toMatchObject({ websearch: "allow" });
});

it("takes the keys out of the settings once OpenCode has read them", () => {
	expect(
		withoutKeys({
			model: "lab/m",
			provider: { lab: { options: { baseURL: "http://x/v1", apiKey: "k" } } },
		}),
	).toEqual({
		model: "lab/m",
		provider: { lab: { options: { baseURL: "http://x/v1" } } },
	});
});

it("points every folder OpenCode reads or writes into the run's temp folder, and turns off what reads the repository's or the machine's settings", () => {
	const env = openCodeEnv({ PATH: "/bin", HOME: "/home/me" }, "/t");
	expect(env).toMatchObject({
		PATH: "/bin",
		HOME: "/t/home",
		XDG_CONFIG_HOME: "/t/xdg/config",
		XDG_DATA_HOME: "/t/xdg/data",
		XDG_STATE_HOME: "/t/xdg/state",
		XDG_CACHE_HOME: "/t/xdg/cache",
		OPENCODE_CONFIG: "/t/opencode/opencode.json",
		OPENCODE_CONFIG_DIR: "/t/opencode",
		OPENCODE_DISABLE_PROJECT_CONFIG: "1",
		OPENCODE_DISABLE_MODELS_FETCH: "1",
		OPENCODE_PURE: "1",
	});
});

it("reads the project's conventions as on Claude Code: CLAUDE.md, else AGENTS.md, before the agent's instructions", () => {
	const has =
		(...names: string[]) =>
		(path: string) =>
			names.some((name) => path === `/w/${name}`);
	expect(conventionsFile("/w", has("AGENTS.md", "CLAUDE.md"))).toBe(
		"/w/CLAUDE.md",
	);
	expect(conventionsFile("/w", has("AGENTS.md"))).toBe("/w/AGENTS.md");
	expect(conventionsFile("/w", has())).toBeUndefined();
	const config = openCodeConfig({
		model: "m/m",
		provider: {},
		providerId: "m",
		tools: ["read"],
		network: [],
		instructions: "/t/instructions.md",
		conventions: "/w/CLAUDE.md",
	});
	expect(config.instructions).toEqual(["/w/CLAUDE.md", "/t/instructions.md"]);
});

it("gives the repository's own skills, .claude/skills, as Claude Code does, beside the agent's, but those the agent has", () => {
	const folders: Record<string, string[]> = {
		"/w/.claude/skills": ["notes", "release"],
		"/s/skills": ["release"],
	};
	const list = (dir: string) => folders[dir] ?? [];
	expect(repoSkillFolders("/w", undefined, list)).toEqual([
		"/w/.claude/skills/notes",
		"/w/.claude/skills/release",
	]);
	expect(repoSkillFolders("/w", "/s", list)).toEqual([
		"/w/.claude/skills/notes",
	]);
	expect(repoSkillFolders("/x", "/s", list)).toEqual([]);
	// A link to a folder out of the repository is not one of its skills: OpenCode would read it.
	const repo = realpathSync(mkdtempSync(join(tmpdir(), "openfabriq-skills-")));
	const skills = join(repo, "w", ".claude", "skills");
	mkdirSync(join(skills, "notes"), { recursive: true });
	mkdirSync(join(repo, "outside"));
	symlinkSync(join(repo, "outside"), join(skills, "away"));
	symlinkSync(join(skills, "notes"), join(skills, "alias"));
	expect(repoSkillFolders(join(repo, "w")).sort()).toEqual([
		join(skills, "alias"),
		join(skills, "notes"),
	]);
	const paths = (skills?: string, repoSkills?: string[]) =>
		openCodeConfig({
			model: "m/m",
			provider: {},
			providerId: "m",
			tools: ["read"],
			network: [],
			instructions: "/i",
			...(skills ? { skills } : {}),
			...(repoSkills ? { repoSkills } : {}),
		}).skills;
	expect(paths("/s", ["/w/.claude/skills/notes"])).toEqual({
		paths: ["/w/.claude/skills/notes", "/s/skills"],
	});
	expect(paths(undefined, ["/w/.claude/skills/notes"])).toEqual({
		paths: ["/w/.claude/skills/notes"],
	});
	expect(paths(undefined, [])).toBeUndefined();
	expect(paths()).toBeUndefined();
});
