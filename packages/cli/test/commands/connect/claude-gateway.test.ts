import { expect, it } from "vitest";
import { connectCommand } from "../../../src/commands/connect/index.js";
import type { ConnectDeps } from "../../../src/commands/connect/shared.js";
import { calls, printed, saved } from "./helpers.js";

function deps(answers: string[], { reachable = true } = {}): ConnectDeps {
	return {
		ask: async () => answers.shift() ?? "",
		print: (text) => printed.push(text),
		fetch: (async (url: string) => {
			calls.push(`GET ${url}`);
			if (!reachable) throw new Error("ECONNREFUSED");
			return { ok: false, status: 404 } as Response;
		}) as typeof fetch,
	};
}

it("keeps the gateway and its key once it answers, whatever it answers", async () => {
	const result = await connectCommand("claude-gateway", deps(["gw-key"]), {
		url: "https://llm.example.com/",
	});
	expect(result).toMatchObject({
		code: 0,
		output: expect.stringContaining(
			"send their requests to https://llm.example.com, with its key",
		),
	});
	expect(calls).toEqual(["GET https://llm.example.com"]);
	expect(saved().claude_gateway).toEqual({
		url: "https://llm.example.com",
		api_key: "gw-key",
	});
});

it("keeps a gateway without a key: the Claude login goes through it", async () => {
	await connectCommand("claude-gateway", deps([""]), {
		url: "http://localhost:4000",
	});
	expect(saved().claude_gateway).toEqual({ url: "http://localhost:4000" });
});

it("saves nothing for a URL the agents would read a secret in, a credential in clear, or a gateway that does not answer", async () => {
	for (const [url, answers, reachable] of [
		["https://user:pw@llm.example.com", ["k"], true],
		["https://llm.example.com/?key=k", [""], true],
		["http://10.0.0.5:4000", ["k"], true],
		["http://10.0.0.5:4000", [""], true],
		["https://llm.example.com", ["k"], false],
	] as const) {
		const result = await connectCommand(
			"claude-gateway",
			deps([...answers], { reachable }),
			{ url },
		);
		expect(result.code).toBe(1);
		expect(result.output).toContain("Nothing was saved.");
	}
	expect(() => saved()).toThrow();
});

it("forgets the gateway with --remove", async () => {
	await connectCommand("claude-gateway", deps(["k"]), {
		url: "https://llm.example.com",
	});
	expect(
		await connectCommand("claude-gateway", deps([]), { remove: true }),
	).toMatchObject({ code: 0 });
	expect(saved().claude_gateway).toBeUndefined();
});
