// "openfabriq mcp" on a machine connected to a studio: each JSON-RPC message read on stdio goes to
// the studio's /mcp with the access of "openfabriq login", and its answer comes back on stdout.
// The studio decides what the person may do, as for any connector.

import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { errorText } from "@openfabriq/runner";
import {
	askTokens,
	readStudioLogin,
	type StudioLogin,
	saveStudioLogin,
	studioUrls,
} from "../studio-access.js";

export interface RelayDeps {
	fetch?: typeof fetch;
	input?: Readable;
	output?: Writable;
}

type Message = Record<string, unknown>;

/** A JSON-RPC error for a request, or nothing for a notification, which gets no answer. */
const failure = (message: Message, text: string): Message | undefined =>
	"id" in message && "method" in message
		? { jsonrpc: "2.0", id: message.id, error: { code: -32000, message: text } }
		: undefined;

/**
 * Relays until the client closes the input. Messages go as they come, each answered under its id:
 * a long tool call holds neither the others nor a ping. A refused access is renewed once, by one
 * request for all, then each request says to log in again.
 */
export async function relayToStudio(
	login: StudioLogin,
	deps: RelayDeps = {},
): Promise<void> {
	const {
		fetch: fetcher = fetch,
		input = process.stdin,
		output = process.stdout,
	} = deps;
	let current = login;
	const post = (message: Message, access: string) =>
		fetcher(studioUrls(current.studio).resource, {
			method: "POST",
			headers: {
				authorization: `Bearer ${access}`,
				"content-type": "application/json",
				accept: "application/json",
			},
			body: JSON.stringify(message),
		});
	/** Set once this machine logged out, or logged in to another studio: nothing is renewed then. */
	let gone = false;
	/** A new access token: another "openfabriq mcp" of this machine may have renewed it already. */
	const renew = async (refused: string): Promise<boolean> => {
		if (current.access_token !== refused) return true;
		const stored = readStudioLogin();
		if (stored?.studio !== current.studio) {
			gone = true;
			return false;
		}
		if (stored.access_token !== refused) {
			current = stored;
			return true;
		}
		const tokens = await askTokens(
			current.studio,
			{
				grant_type: "refresh_token",
				refresh_token: current.refresh_token,
				client_id: current.client_id,
			},
			fetcher,
		);
		if (!tokens) return false;
		current = { ...current, ...tokens };
		saveStudioLogin(current);
		return true;
	};
	let renewing: Promise<boolean> | undefined;
	const relay = async (message: Message): Promise<Message | undefined> => {
		try {
			const sent = current.access_token;
			let response = await post(message, sent);
			if (response.status === 401) {
				renewing ??= renew(sent).finally(() => {
					renewing = undefined;
				});
				if (await renewing)
					response = await post(message, current.access_token);
			}
			if (response.status === 401)
				return failure(
					message,
					gone
						? `This machine is no longer connected to ${current.studio}: restart this MCP server.`
						: `${current.studio} no longer accepts this machine's access: run "openfabriq login ${current.studio}" in a terminal.`,
				);
			if (response.status === 202) return undefined;
			if (!response.ok)
				return failure(
					message,
					`${current.studio} answered ${response.status}: ${(await response.text()).slice(0, 200)}`,
				);
			return (await response.json()) as Message;
		} catch (error) {
			return failure(
				message,
				`Cannot reach ${current.studio}: ${errorText(error)}`,
			);
		}
	};
	const write = (message: Message | undefined) => {
		if (message) output.write(`${JSON.stringify(message)}\n`);
	};

	const pending = new Set<Promise<void>>();
	const lines = createInterface({
		input,
		crlfDelay: Number.POSITIVE_INFINITY,
	});
	for await (const line of lines) {
		if (!line.trim()) continue;
		let message: unknown;
		try {
			message = JSON.parse(line);
		} catch {
			write({
				jsonrpc: "2.0",
				id: null,
				error: { code: -32700, message: "Parse error" },
			});
			continue;
		}
		if (typeof message !== "object" || message === null) continue;
		const answered = relay(message as Message).then(write);
		pending.add(answered);
		answered.finally(() => pending.delete(answered));
	}
	// The client closed its input: the answers on their way still go out.
	await Promise.all(pending);
}
