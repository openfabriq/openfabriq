import { readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import type {
	ApiKeyAuth,
	Credential,
	CredentialStore,
} from "@earendil-works/pi-ai";
import {
	builtinModels,
	builtinProviders,
} from "@earendil-works/pi-ai/providers/all";
import { writeFileAtomic } from "../files.js";
import { piAuthPath } from "./secrets.js";

/** The version of Pi's login tool whose file the engine reads: the pi-ai it runs. */
export const PI_AI_VERSION = "1.6.0";

// One change of the logins at a time, for every run of the engine: two runs that refreshed the same
// login at once would both spend its refresh token, which the provider replaces at the first use.
let loginChanges: Promise<unknown> = Promise.resolve();

/**
 * The logins of providers that use one, such as a ChatGPT plan, in the engine's own file: Pi reads
 * and refreshes them, the agent's shell never sees the file. Never Anthropic's: Pi's Claude login
 * is billed as extra usage and its requests pass for Claude Code; a key or Claude Code is the way.
 */
export function fileCredentials(file: string): CredentialStore {
	const all = (): Record<string, Credential> => {
		try {
			return JSON.parse(readFileSync(file, "utf8"));
		} catch {
			return {};
		}
	};
	const usable = (providerId: string) => providerId !== "anthropic";
	return {
		read: async (providerId) =>
			usable(providerId) ? all()[providerId] : undefined,
		list: async () =>
			Object.entries(all())
				.filter(([providerId]) => usable(providerId))
				.map(([providerId, credential]) => ({
					providerId,
					type: credential.type,
				})),
		modify: (providerId, change) => {
			const changed = loginChanges.then(async () => {
				if (!usable(providerId)) return undefined;
				const logins = all();
				const next = await change(logins[providerId]);
				if (next)
					writeFileAtomic(
						file,
						`${JSON.stringify({ ...logins, [providerId]: next }, null, 2)}\n`,
						0o600,
					);
				return next ?? logins[providerId];
			});
			loginChanges = changed.catch(() => {});
			return changed;
		},
		delete: async () => {},
	};
}

/** Whether the engine reaches a provider, by a login or a key, and how to give it one. */
export interface ProviderAccess {
	ready?: "login" | "key";
	fix: string;
}

/** What Pi finds for a provider in the engine's logins and environment, as a run would. */
export async function providerAccess(
	provider: string,
	file = piAuthPath(),
): Promise<ProviderAccess> {
	const found = await builtinModels({
		credentials: fileCredentials(file),
	}).checkAuth(provider);
	return {
		...(found ? { ready: found.type === "oauth" ? "login" : "key" } : {}),
		fix: await howToReach(provider, file),
	};
}

/** A login with Pi's tool, moved where the engine reads it, or the provider's key in the environment. */
async function howToReach(provider: string, file: string): Promise<string> {
	const auth = builtinProviders().find((p) => p.id === provider)?.auth;
	const ways: string[] = [];
	if (auth?.oauth && provider !== "anthropic")
		ways.push(
			`log in: cd ${dirname(file)} && npx @earendil-works/pi-ai@${PI_AI_VERSION} login ${provider} && mv auth.json ${basename(file)}`,
		);
	if (auth?.apiKey) {
		const variables = await variablesRead(auth.apiKey);
		ways.push(
			`set ${variables.length === 1 ? variables[0] : `the ${auth.apiKey.name}`} in the engine's environment`,
		);
	}
	return ways.join(", or ") || `see Pi's documentation for ${provider}`;
}

/**
 * The environment variables a provider's key is read from, asked of Pi with an empty environment.
 * shortcut: relies on Pi asking for its variables by name; a provider that reads several (AWS) is named instead.
 */
async function variablesRead(apiKey: ApiKeyAuth): Promise<string[]> {
	const asked: string[] = [];
	await apiKey
		.resolve({
			ctx: {
				env: async (name) => {
					asked.push(name);
					return undefined;
				},
				fileExists: async () => false,
			},
			signal: new AbortController().signal,
		})
		.catch(() => undefined);
	return asked;
}
