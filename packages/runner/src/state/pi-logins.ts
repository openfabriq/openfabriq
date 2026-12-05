import { readFileSync } from "node:fs";
import type { Credential, CredentialStore } from "@earendil-works/pi-ai";
import { writeFileAtomic } from "../files.js";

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
