import { createHash } from "node:crypto";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type exec, secretsPath } from "@openfabriq/runner";
import { beforeEach, expect, it, vi } from "vitest";
import {
	loginCommand,
	logoutCommand,
	studioOrigin,
} from "../../src/commands/login.js";
import { readStudioLogin, saveStudioLogin } from "../../src/studio-access.js";

const STUDIO = "https://factory.acme.dev";

beforeEach(() => {
	process.env.OPENFABRIQ_HOME = mkdtempSync(join(tmpdir(), "openfabriq-home-"));
});

/** The team's studio as fetch sees it: it registers the CLI and trades the code for tokens. */
function fakeStudio(options: { register?: number } = {}) {
	const seen: { register?: Record<string, unknown>; token?: URLSearchParams } =
		{};
	let challenge = "";
	const fetcher = (async (
		input: string | URL | Request,
		init?: RequestInit,
	) => {
		const url = String(input);
		if (url === `${STUDIO}/oauth/register`) {
			seen.register = JSON.parse(String(init?.body));
			return options.register
				? new Response("{}", { status: options.register })
				: Response.json({ client_id: "cli-1" }, { status: 201 });
		}
		if (url === `${STUDIO}/oauth/token`) {
			const fields = new URLSearchParams(String(init?.body));
			seen.token = fields;
			const verified =
				createHash("sha256")
					.update(fields.get("code_verifier") ?? "")
					.digest("base64url") === challenge;
			return verified && fields.get("code") === "abc"
				? Response.json({ access_token: "a1", refresh_token: "r1" })
				: Response.json({ error: "invalid_grant" }, { status: 400 });
		}
		return new Response("", { status: 404 });
	}) as typeof fetch;
	/** The browser "open" starts: the person signs in, and the studio sends them back with this query. */
	const browser = (query: (state: string) => string) =>
		(async (_command: string, [signIn = ""]: string[]) => {
			const asked = new URL(signIn);
			challenge = asked.searchParams.get("code_challenge") ?? "";
			await fetch(
				`${asked.searchParams.get("redirect_uri")}?${query(asked.searchParams.get("state") ?? "")}`,
			);
			return "";
		}) as typeof exec;
	return { fetcher, seen, browser };
}

const printed: string[] = [];
const print = (text: string) => printed.push(text);

it("connects this machine to the studio and keeps the access for its owner only", async () => {
	const { fetcher, seen, browser } = fakeStudio();
	const result = await loginCommand("factory.acme.dev", {
		fetch: fetcher,
		exec: browser((state) => `code=abc&state=${state}`),
		print,
	});
	expect(result.code).toBe(0);
	expect(printed.at(-1)).toMatch(new RegExp(`^Connected to ${STUDIO}:`));
	// Not asked: it says how to add the server to the assistants.
	expect(result.output).toContain('"openfabriq mcp setup"');
	expect(seen.register?.redirect_uris).toEqual([
		expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/callback$/),
	]);
	expect(seen.token?.get("resource")).toBe(`${STUDIO}/mcp`);
	expect(readStudioLogin()).toEqual({
		studio: STUDIO,
		client_id: "cli-1",
		access_token: "a1",
		refresh_token: "r1",
	});
	// With the engine's tokens, in the folder no agent's sandbox reads.
	expect(statSync(secretsPath()).mode & 0o777).toBe(0o600);
});

it("says which studio a new login replaces", async () => {
	saveStudioLogin({
		studio: "https://old.acme.dev",
		client_id: "c",
		access_token: "a",
		refresh_token: "r",
	});
	const { fetcher, browser } = fakeStudio();
	const result = await loginCommand(STUDIO, {
		fetch: fetcher,
		exec: browser((state) => `code=abc&state=${state}`),
		print,
	});
	expect(result.code).toBe(0);
	expect(printed.at(-1)).toContain("instead of https://old.acme.dev");
});

it("then adds the server to the assistants, after a yes", async () => {
	const { fetcher, browser } = fakeStudio();
	const signIn = browser((state) => `code=abc&state=${state}`);
	const ran: string[] = [];
	const exec = (async (command: string, args: string[]) => {
		if (command === "open" || command === "xdg-open")
			return signIn(command, args);
		ran.push([command, ...args].join(" "));
		if (args.includes("get")) throw new Error("no such server");
		return "";
	}) as typeof signIn;
	// A PATH where only Claude Code is installed.
	const bin = mkdtempSync(join(tmpdir(), "openfabriq-bin-"));
	writeFileSync(join(bin, "claude"), "");
	vi.stubEnv("PATH", bin);
	const result = await loginCommand(STUDIO, {
		fetch: fetcher,
		exec,
		print,
		confirm: async () => true,
	}).finally(() => vi.unstubAllEnvs());
	expect(result.output).toContain("✓ Claude Code: added");
	expect(ran).toContain(
		"claude mcp add --scope user openfabriq -- openfabriq mcp",
	);
});

it("saves nothing when the person does not allow the access", async () => {
	const { fetcher, browser } = fakeStudio();
	const result = await loginCommand(STUDIO, {
		fetch: fetcher,
		exec: browser((state) => `error=access_denied&state=${state}`),
		print,
	});
	expect(result).toEqual({
		code: 1,
		output: `${STUDIO} did not allow the access (access_denied). Nothing was saved.`,
	});
	expect(readStudioLogin()).toBeUndefined();
});

it("ignores a callback with another state, then gives up", async () => {
	const { fetcher, browser } = fakeStudio();
	const result = await loginCommand(STUDIO, {
		fetch: fetcher,
		exec: browser(() => "code=abc&state=forged"),
		print,
		timeoutMs: 100,
	});
	expect(result.code).toBe(1);
	expect(result.output).toContain("did not come back within 10 minutes");
	expect(readStudioLogin()).toBeUndefined();
});

it("refuses an address that is not https, and a server that is not a studio", async () => {
	expect(studioOrigin("http://factory.acme.dev")).toBeUndefined();
	expect(studioOrigin("https://factory.acme.dev/mcp")).toBe(STUDIO);
	expect((await loginCommand(undefined, { print })).output).toContain(
		"Usage: openfabriq login",
	);
	const { fetcher } = fakeStudio({ register: 404 });
	const result = await loginCommand(STUDIO, { fetch: fetcher, print });
	expect(result.code).toBe(1);
	expect(result.output).toContain("does not take connections");
});

it("forgets the access on logout", () => {
	expect(logoutCommand().output).toBe(
		"This machine is not connected to a studio.",
	);
	saveStudioLogin({
		studio: STUDIO,
		client_id: "c",
		access_token: "a",
		refresh_token: "r",
	});
	expect(logoutCommand().output).toContain(`forgot its access to ${STUDIO}`);
	expect(readStudioLogin()).toBeUndefined();
});
