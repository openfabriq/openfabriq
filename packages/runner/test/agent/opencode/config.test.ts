import { expect, it } from "vitest";
import {
	modelProvider,
	openCodeConfig,
	openCodeEnv,
	withoutKeys,
} from "../../../src/agent/opencode/config.js";

const mistral = { mistral: { api_key: "m-key" } };
const endpoints = {
	endpoints: {
		lab: {
			url: "http://10.0.0.5:8000/v1",
			api_key: "l-key",
			models: ["qwen-coder"],
		},
	},
};

it("calls a Mistral model with the engine's key, at Mistral's host, priced from the catalog", () => {
	expect(modelProvider("mistral/mistral-large-latest", mistral)).toEqual({
		id: "mistral",
		provider: { mistral: { options: { apiKey: "m-key" } } },
		hosts: ["api.mistral.ai"],
		priced: true,
	});
});

it("says what is missing for a model: Mistral's key, a model of its catalog, a provider of this engine", () => {
	expect(modelProvider("mistral/mistral-large-latest", {})).toEqual({
		problem:
			'model mistral/mistral-large-latest needs Mistral, not connected on this engine: run "openfabriq connect mistral"',
	});
	expect(
		(modelProvider("mistral/devstral-medium", mistral) as { problem: string })
			.problem,
	).toMatch(
		/^mistral\/devstral-medium is not a Mistral model OpenCode calls with tools: .*mistral\/mistral-large-latest/,
	);
	expect(modelProvider("acme/m", mistral)).toEqual({
		problem:
			'model acme/m names provider "acme", not connected on this engine: connect Mistral ("openfabriq connect mistral") or an OpenAI-compatible endpoint ("openfabriq connect endpoint acme --url <its base URL>")',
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
			read: "allow",
			glob: "allow",
			grep: "allow",
			list: "allow",
			bash: "allow",
			skill: "allow",
			"openfabriq_*": "allow",
			external_directory: "deny",
		},
		instructions: ["/t/instructions.md"],
		skills: { paths: ["/s/skills"] },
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
		OPENCODE_MODELS_PATH: "/t/opencode/models.json",
		OPENCODE_DISABLE_PROJECT_CONFIG: "1",
		OPENCODE_DISABLE_MODELS_FETCH: "1",
		OPENCODE_PURE: "1",
	});
});
