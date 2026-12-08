import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { secretsPath } from "@openfabriq/runner";
import { expect, it } from "vitest";
import { connectCommand } from "../../../src/commands/connect/index.js";
import type { ConnectDeps } from "../../../src/commands/connect/shared.js";
import { calls, home, printed, saved } from "./helpers.js";

/** A provider that lists `models`, or answers `status` to any key. */
function deps(
	answers: string[],
	{ models = ["qwen-coder"], status = 200 } = {},
): ConnectDeps {
	return {
		ask: async () => answers.shift() ?? "",
		print: (text) => printed.push(text),
		fetch: (async (url: string, init: RequestInit) => {
			calls.push(
				`GET ${url} ${(init.headers as Record<string, string>).Authorization ?? "none"}`,
			);
			return {
				ok: status < 300,
				status,
				json: async () => ({ data: models.map((id) => ({ id })) }),
			} as Response;
		}) as typeof fetch,
	};
}

it("tests a provider's key, then keeps it on this machine beside the others", async () => {
	writeFileSync(
		join(home, "secrets.json"),
		JSON.stringify({ providers: { openai: { api_key: "o" } } }),
	);
	const result = await connectCommand("provider", deps(["m-key"]), {
		name: "mistral",
	});
	expect(result).toMatchObject({
		code: 0,
		output: expect.stringContaining("Mistral connected."),
	});
	expect(calls).toEqual(["GET https://api.mistral.ai/v1/models Bearer m-key"]);
	expect(saved()).toEqual({
		providers: { openai: { api_key: "o" }, mistral: { api_key: "m-key" } },
	});
});

it("never copies a key of the environment to the file, and says when one still gives a removed provider", async () => {
	process.env.OPENFABRIQ_PROVIDER_OPENAI_API_KEY = "sk-env";
	try {
		await connectCommand("provider", deps(["m-key"]), { name: "mistral" });
		expect(saved()).toEqual({ providers: { mistral: { api_key: "m-key" } } });
		const removed = await connectCommand("provider", deps([]), {
			name: "openai",
			remove: true,
		});
		expect(removed.output).toContain(
			"OPENFABRIQ_PROVIDER_OPENAI_API_KEY still gives its key: unset it too.",
		);
		expect(saved()).toEqual({ providers: { mistral: { api_key: "m-key" } } });
	} finally {
		delete process.env.OPENFABRIQ_PROVIDER_OPENAI_API_KEY;
	}
});

it("saves no key the provider refuses, and one it cannot test with a warning", async () => {
	expect(
		await connectCommand("provider", deps(["bad"], { status: 401 }), {
			name: "openai",
		}),
	).toEqual({
		code: 1,
		output: "The key does not work (OpenAI answered 401). Nothing was saved.",
	});
	const untested = await connectCommand("provider", deps(["a-key"]), {
		name: "anthropic",
	});
	expect(calls).toEqual(["GET https://api.openai.com/v1/models Bearer bad"]);
	expect(untested.output).toContain(
		"The key could not be tested here: the first run will tell.",
	);
	expect(saved().providers.anthropic).toEqual({ api_key: "a-key" });
});

it("refuses a provider it cannot connect, and removes one", async () => {
	const output = async (name: string) =>
		(await connectCommand("provider", deps(["k"]), { name })).output;
	expect(await output("amazon-bedrock")).toMatch(
		/^Amazon Bedrock takes more than a key/,
	);
	expect(await output("acme")).toMatch(
		/^"acme" is not a provider OpenCode calls with a key/,
	);
	expect((await connectCommand("provider", deps([]))).output).toMatch(
		/^Usage: openfabriq connect provider <id>/,
	);
	await connectCommand("provider", deps(["k"]), { name: "openai" });
	expect(
		await connectCommand("provider", deps([]), {
			name: "openai",
			remove: true,
		}),
	).toEqual({ code: 0, output: "OpenAI removed." });
	expect(saved().providers).toEqual({});
});

it("connects an OpenAI-compatible endpoint: the models it serves, under its name", async () => {
	writeFileSync(
		join(home, "secrets.json"),
		JSON.stringify({
			endpoints: { other: { url: "https://o/v1", models: ["m"] } },
		}),
	);
	const result = await connectCommand(
		"endpoint",
		deps(["l-key"], { models: ["qwen-coder", "llama"] }),
		{
			name: "lab",
			url: "https://llm.acme.dev/v1/",
		},
	);
	expect(result).toEqual({
		code: 0,
		output:
			"Endpoint lab connected: agents with runtime: opencode can use lab/qwen-coder and lab/llama. Saved in " +
			secretsPath() +
			'. Run "openfabriq connect endpoint lab --url https://llm.acme.dev/v1" again when it serves other models.',
	});
	expect(calls).toEqual(["GET https://llm.acme.dev/v1/models Bearer l-key"]);
	expect(saved()).toEqual({
		endpoints: {
			other: { url: "https://o/v1", models: ["m"] },
			lab: {
				url: "https://llm.acme.dev/v1",
				api_key: "l-key",
				models: ["qwen-coder", "llama"],
			},
		},
	});
});

it("connects an endpoint without a key, over http on a private network", async () => {
	await connectCommand("endpoint", deps([""]), {
		name: "lab",
		url: "http://10.0.0.5:8000/v1",
	});
	expect(calls).toEqual(["GET http://10.0.0.5:8000/v1/models none"]);
	expect(saved().endpoints.lab).toEqual({
		url: "http://10.0.0.5:8000/v1",
		models: ["qwen-coder"],
	});
});

it("refuses an endpoint it cannot use, and says why", async () => {
	const refused = async (
		name: string | undefined,
		url: string | undefined,
		answers: string[] = [""],
		more = {},
	) =>
		(
			await connectCommand("endpoint", deps(answers, more), {
				...(name ? { name } : {}),
				...(url ? { url } : {}),
			})
		).output;
	expect(await refused(undefined, "https://x/v1")).toBe(
		"Usage: openfabriq connect endpoint <name> --url <base URL> [--remove], like openfabriq connect endpoint lab --url http://10.0.0.5:8000/v1",
	);
	expect(await refused("mistral", "https://x/v1")).toBe(
		'"mistral" is Mistral\'s own name: run "openfabriq connect provider mistral", or give the endpoint another name.',
	);
	expect(await refused("Lab", "https://x/v1")).toBe(
		"An endpoint's name is lowercase letters, digits and dashes, like lab: models are named lab/<model>.",
	);
	expect(await refused("lab", undefined)).toContain("Usage:");
	expect(await refused("lab", "http://10.0.0.5/v1", ["key"])).toBe(
		"Over http the key would travel in clear: use https, or an endpoint that needs no key. Nothing was saved.",
	);
	expect(await refused("lab", "https://x/v1", [""], { models: [] })).toBe(
		"https://x/v1/models lists no model. Nothing was saved.",
	);
	expect(await refused("lab", "https://x/v1", [""], { status: 404 })).toBe(
		"The endpoint does not answer (https://x/v1/models answered 404). Nothing was saved.",
	);
});

it("removes an endpoint", async () => {
	writeFileSync(
		join(home, "secrets.json"),
		JSON.stringify({
			endpoints: { lab: { url: "https://o/v1", models: ["m"] } },
		}),
	);
	expect(
		await connectCommand("endpoint", deps([]), { name: "lab", remove: true }),
	).toEqual({ code: 0, output: "Endpoint lab removed." });
	expect(saved()).toEqual({ endpoints: {} });
});

it("refuses an endpoint's URL that carries a credential", async () => {
	for (const url of [
		"https://user:pass@gw.example/v1",
		"https://gw.example/v1?api-key=secret",
	])
		expect(
			await connectCommand("endpoint", deps([""]), { name: "gw", url }),
		).toMatchObject({
			code: 1,
			output: expect.stringContaining("would carry a secret"),
		});
	expect(calls).toEqual([]);
});
