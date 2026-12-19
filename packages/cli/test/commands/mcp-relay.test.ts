import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { beforeEach, expect, it } from "vitest";
import { relayToStudio } from "../../src/commands/mcp-relay.js";
import {
	forgetStudioLogin,
	readStudioLogin,
	type StudioLogin,
	saveStudioLogin,
} from "../../src/studio-access.js";

const STUDIO = "https://factory.acme.dev";
const login: StudioLogin = {
	studio: STUDIO,
	client_id: "cli-1",
	access_token: "a1",
	refresh_token: "r1",
};

beforeEach(() => {
	process.env.OPENFABRIQ_HOME = mkdtempSync(join(tmpdir(), "openfabriq-home-"));
	saveStudioLogin(login);
});

/** The studio's /mcp, which accepts only `valid`, and its token endpoint. */
function studio(
	valid: string,
	options: { refresh?: { from: string; to: string }; slow?: string } = {},
) {
	const calls: string[] = [];
	const fetcher = (async (
		input: string | URL | Request,
		init?: RequestInit,
	) => {
		const url = String(input);
		if (url === `${STUDIO}/oauth/token`) {
			const fields = new URLSearchParams(String(init?.body));
			calls.push(`token ${fields.get("refresh_token")}`);
			return options.refresh &&
				fields.get("refresh_token") === options.refresh.from
				? Response.json({
						access_token: options.refresh.to,
						refresh_token: "r2",
					})
				: Response.json({ error: "invalid_grant" }, { status: 400 });
		}
		const bearer = new Headers(init?.headers).get("authorization");
		const message = JSON.parse(String(init?.body));
		calls.push(`mcp ${bearer}`);
		if (bearer !== `Bearer ${valid}`) return new Response("", { status: 401 });
		if (!("id" in message)) return new Response(null, { status: 202 });
		if (message.method === options.slow)
			await new Promise((resolve) => setTimeout(resolve, 50));
		return Response.json({ jsonrpc: "2.0", id: message.id, result: { ok: 1 } });
	}) as typeof fetch;
	return { fetcher, calls };
}

/** What the relay writes for these lines, once the client closes its input. */
async function run(lines: object[], fetcher: typeof fetch): Promise<unknown[]> {
	const input = new PassThrough();
	const output = new PassThrough();
	let written = "";
	output.on("data", (chunk) => {
		written += chunk;
	});
	input.end(lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
	await relayToStudio(login, { input, output, fetch: fetcher });
	return written
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l));
}

const request = { jsonrpc: "2.0", id: 1, method: "tools/list" };
const notification = { jsonrpc: "2.0", method: "notifications/initialized" };
const ok = (id: number) => ({ jsonrpc: "2.0", id, result: { ok: 1 } });

it("relays each request to the studio with the access, and notifications without an answer", async () => {
	const { fetcher, calls } = studio("a1");
	expect(await run([notification, request], fetcher)).toEqual([ok(1)]);
	expect(calls).toEqual(["mcp Bearer a1", "mcp Bearer a1"]);
});

it("answers a quick request while a long one runs", async () => {
	const { fetcher } = studio("a1", { slow: "tools/call" });
	const answers = await run(
		[
			{ ...request, id: 1, method: "tools/call" },
			{ ...request, id: 2 },
		],
		fetcher,
	);
	expect(answers).toEqual([ok(2), ok(1)]);
});

it("renews an expired access once for requests refused together, and keeps it", async () => {
	const { fetcher, calls } = studio("a2", {
		refresh: { from: "r1", to: "a2" },
	});
	const answers = await run([request, { ...request, id: 2 }], fetcher);
	expect(answers).toHaveLength(2);
	expect(calls.filter((c) => c.startsWith("token"))).toEqual(["token r1"]);
	expect(readStudioLogin()).toEqual({
		...login,
		access_token: "a2",
		refresh_token: "r2",
	});
});

it("takes the access another openfabriq mcp of this machine renewed", async () => {
	saveStudioLogin({ ...login, access_token: "a3", refresh_token: "r3" });
	const { fetcher, calls } = studio("a3");
	expect(await run([request], fetcher)).toEqual([ok(1)]);
	expect(calls).toEqual(["mcp Bearer a1", "mcp Bearer a3"]);
});

it("never logs this machine back in after a logout, or over a login to another studio", async () => {
	for (const after of [
		undefined,
		{ ...login, studio: "https://other.acme.dev" },
	]) {
		if (after) saveStudioLogin(after);
		else forgetStudioLogin();
		const { fetcher, calls } = studio("a2", {
			refresh: { from: "r1", to: "a2" },
		});
		expect(await run([request], fetcher)).toEqual([
			{
				jsonrpc: "2.0",
				id: 1,
				error: {
					code: -32000,
					message: `This machine is no longer connected to ${STUDIO}: restart this MCP server.`,
				},
			},
		]);
		expect(calls).toEqual(["mcp Bearer a1"]);
		expect(readStudioLogin()).toEqual(after);
	}
});

it("says to log in again when the studio no longer takes the access", async () => {
	const { fetcher } = studio("other");
	expect(await run([request, notification], fetcher)).toEqual([
		{
			jsonrpc: "2.0",
			id: 1,
			error: {
				code: -32000,
				message: `${STUDIO} no longer accepts this machine's access: run "openfabriq login ${STUDIO}" in a terminal.`,
			},
		},
	]);
});

it("answers a request when the studio cannot be reached", async () => {
	const unreachable = (async () => {
		throw new Error("getaddrinfo ENOTFOUND factory.acme.dev");
	}) as typeof fetch;
	expect(await run([request], unreachable)).toEqual([
		{
			jsonrpc: "2.0",
			id: 1,
			error: {
				code: -32000,
				message: `Cannot reach ${STUDIO}: getaddrinfo ENOTFOUND factory.acme.dev`,
			},
		},
	]);
});
