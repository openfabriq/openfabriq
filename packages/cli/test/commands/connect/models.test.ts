import { writeFileSync } from "node:fs";
import { join } from "node:path";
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

it("tests the Mistral key, then keeps it on this machine", async () => {
	const result = await connectCommand("mistral", deps(["m-key"]));
	expect(result).toMatchObject({
		code: 0,
		output: expect.stringContaining("Mistral connected."),
	});
	expect(calls).toEqual(["GET https://api.mistral.ai/v1/models Bearer m-key"]);
	expect(saved()).toEqual({ mistral: { api_key: "m-key" } });
	expect(printed.join("\n")).toContain("console.mistral.ai");
});

it("saves no Mistral key that Mistral refuses", async () => {
	expect(
		await connectCommand("mistral", deps(["bad"], { status: 401 })),
	).toEqual({
		code: 1,
		output: "The key does not work (Mistral answered 401). Nothing was saved.",
	});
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
			join(home, "secrets.json") +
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
		'"mistral" is Mistral\'s own name: run "openfabriq connect mistral", or give the endpoint another name.',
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
