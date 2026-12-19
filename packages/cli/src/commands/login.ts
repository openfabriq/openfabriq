// openfabriq login <studio>: connects this machine to a team's studio, with the OAuth of its MCP
// connector (sign-in with GitHub, or the studio's password), so that "openfabriq mcp" relays to
// it, then adds that server to Claude Code and OpenCode after a yes: the team's factory in the
// assistant, with one command. openfabriq logout forgets that access.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { errorText, type exec } from "@openfabriq/runner";
import { newSecret, pkceChallenge } from "@openfabriq/studio";
import type { CommandResult } from "../result.js";
import {
	askTokens,
	forgetStudioLogin,
	readStudioLogin,
	saveStudioLogin,
	studioUrls,
} from "../studio-access.js";
import { openInBrowser } from "./connect/shared.js";
import { setUpAssistants } from "./mcp-setup.js";

const USAGE =
	"Usage: openfabriq login <the https address of your team's studio>";

export interface LoginDeps {
	fetch?: typeof fetch;
	/** Runs the command that opens the sign-in page in the browser, and the assistants' own. */
	exec?: typeof exec;
	print: (text: string) => void;
	/** Asks before adding the server to the assistants; without it, says how to add it. */
	confirm?: (question: string) => Promise<boolean>;
	timeoutMs?: number;
}

/** The studio's origin from what was typed, https only; a bare host name means https. */
export function studioOrigin(given: string | undefined): string | undefined {
	if (!given) return undefined;
	const typed = given.includes("://") ? given : `https://${given}`;
	const url = URL.canParse(typed) ? new URL(typed) : undefined;
	return url?.protocol === "https:" && !url.username && !url.password
		? url.origin
		: undefined;
}

/** The client id the studio gives this redirect address, or why there is none. */
async function register(
	studio: string,
	redirect: string,
	fetcher: typeof fetch,
): Promise<{ clientId: string } | { refused: string }> {
	try {
		const response = await fetcher(studioUrls(studio).register, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				client_name: "openfabriq CLI",
				redirect_uris: [redirect],
				grant_types: ["authorization_code", "refresh_token"],
				response_types: ["code"],
				token_endpoint_auth_method: "none",
			}),
		});
		const clientId = response.ok
			? ((await response.json()) as { client_id?: unknown }).client_id
			: undefined;
		return typeof clientId === "string"
			? { clientId }
			: {
					refused: `${studio} does not take connections: is it your team's studio, with a domain and a sign-in (GitHub or a password)?`,
				};
	} catch (error) {
		return {
			refused: `Cannot reach ${studio} (${errorText(error)}). Check the address of your team's studio.`,
		};
	}
}

export async function loginCommand(
	given: string | undefined,
	deps: LoginDeps,
): Promise<CommandResult> {
	const studio = studioOrigin(given);
	if (!studio) return { code: 1, output: USAGE };
	const fetcher = deps.fetch ?? fetch;
	const urls = studioUrls(studio);
	const state = newSecret();
	let back: (answer: { code?: string; error?: string }) => void = () => {};
	const callback = new Promise<{ code?: string; error?: string }>((resolve) => {
		back = resolve;
	});
	const server = createServer((req, res) => {
		const url = new URL(req.url ?? "/", "http://127.0.0.1");
		// Only this address: a web page that renamed its domain to 127.0.0.1 never reads the code.
		if (req.headers.host !== new URL(redirect).host)
			return res.writeHead(421).end();
		if (url.pathname !== "/callback" || url.searchParams.get("state") !== state)
			return res.writeHead(404).end();
		const code = url.searchParams.get("code");
		// Closed after the answer, so that the command ends at once.
		res.writeHead(200, {
			"content-type": "text/plain; charset=utf-8",
			connection: "close",
		});
		res.end(
			code
				? "openfabriq is connected: go back to the terminal."
				: "Not connected: see the terminal.",
		);
		back(
			code ? { code } : { error: url.searchParams.get("error") ?? "no code" },
		);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`;
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const registered = await register(studio, redirect, fetcher);
		if ("refused" in registered) return { code: 1, output: registered.refused };
		const { clientId } = registered;
		const verifier = newSecret();
		const signIn = `${urls.authorize}?${new URLSearchParams({
			response_type: "code",
			client_id: clientId,
			redirect_uri: redirect,
			code_challenge: pkceChallenge(verifier),
			code_challenge_method: "S256",
			state,
			resource: urls.resource,
		})}`;
		deps.print(
			`Opening ${signIn} : sign in, then "Allow". Waiting up to 10 minutes...`,
		);
		await openInBrowser(signIn, deps.exec);
		const timeout = new Promise<undefined>((resolve) => {
			timer = setTimeout(
				() => resolve(undefined),
				deps.timeoutMs ?? 10 * 60_000,
			);
		});
		const answer = await Promise.race([callback, timeout]);
		if (!answer?.code)
			return {
				code: 1,
				output: answer
					? `${studio} did not allow the access (${answer.error}). Nothing was saved.`
					: `The sign-in did not come back within 10 minutes. Nothing was saved: run "openfabriq login ${studio}" again.`,
			};
		const tokens = await askTokens(
			studio,
			{
				grant_type: "authorization_code",
				code: answer.code,
				redirect_uri: redirect,
				client_id: clientId,
				code_verifier: verifier,
				resource: urls.resource,
			},
			fetcher,
		).catch(() => undefined);
		if (!tokens)
			return {
				code: 1,
				output: `${studio} did not give the access. Nothing was saved: run "openfabriq login ${studio}" again.`,
			};
		const before = readStudioLogin()?.studio;
		saveStudioLogin({ studio, client_id: clientId, ...tokens });
		deps.print(
			`Connected to ${studio}${before && before !== studio ? `, instead of ${before}` : ""}: "openfabriq mcp" now relays to its factory. "openfabriq logout" to stop.`,
		);
	} finally {
		clearTimeout(timer);
		server.closeAllConnections();
		server.close();
	}
	// Once the sign-in's server is closed: the question waits on the person.
	const setup = deps.confirm
		? (
				await setUpAssistants({
					...(deps.exec ? { run: deps.exec } : {}),
					confirm: deps.confirm,
				})
			).lines
		: ['"openfabriq mcp setup" adds that server to Claude Code and OpenCode.'];
	return { code: 0, output: setup.join("\n") };
}

export function logoutCommand(): CommandResult {
	const studio = readStudioLogin()?.studio;
	if (!studio)
		return { code: 0, output: "This machine is not connected to a studio." };
	forgetStudioLogin();
	return {
		code: 0,
		output: `This machine forgot its access to ${studio}: "openfabriq mcp" serves the projects applied here again.`,
	};
}
