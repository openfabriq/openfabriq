import { existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { errorText, readJsonIfExists, writeFileAtomic } from "../files.js";
import {
	ensureFactorySecretsDir,
	factorySecretsDir,
} from "./factory-secrets.js";
import { home, studioTokenPath } from "./projects.js";

// Tokens for Slack and Sentry, and the relay's, stay on this machine: in
// ~/.openfabriq/secrets/engine_secrets.json, readable by the user only, or in environment variables that win over the file. Never in
// openfabriq/, never in an agent's environment (credentialFreeEnv strips them).

export interface Secrets {
	/** Mentions come through the relay; the bot token reads threads and replies. */
	slack?: { bot_token?: string };
	/** Linear's app token stays in the relay, which refreshes it. */
	relay?: { url: string; token: string };
	/** url: the Sentry the token was tested against, for information. */
	sentry?: { token?: string; url?: string };
	/** The GitHub App "openfabriq connect github" created; GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY win. */
	github?: {
		app_id?: string;
		slug?: string;
		private_key?: string;
		/** With `connect github --url`: the app's client for sign-in with GitHub, and the studio it comes back to. */
		client_id?: string;
		client_secret?: string;
		studio_url?: string;
	};
	/** OpenCode's model providers, by their id in models.dev: "openfabriq connect provider". */
	providers?: Record<string, { api_key?: string }>;
	/** OpenAI-compatible endpoints, by name: the models are `<name>/<model>`. */
	endpoints?: Record<
		string,
		{ url: string; api_key?: string; models: string[] }
	>;
	/**
	 * A gateway in front of Claude Code's model, set by the operator only: "openfabriq connect
	 * claude-gateway", or OPENFABRIQ_CLAUDE_GATEWAY_URL and OPENFABRIQ_CLAUDE_GATEWAY_KEY, which win.
	 */
	claude_gateway?: { url: string; api_key?: string };
	/** "openfabriq login": the team's studio that "openfabriq mcp" relays to, and its OAuth access. */
	studio_login?: {
		studio: string;
		client_id: string;
		access_token: string;
		refresh_token: string;
	};
}

const ENV: [keyof Secrets, string, string][] = [
	["slack", "bot_token", "OPENFABRIQ_SLACK_BOT_TOKEN"],
	["sentry", "token", "OPENFABRIQ_SENTRY_TOKEN"],
];

/**
 * In the folder every sandbox denies whole. On Linux a file denied alone is a mount over it, which
 * writing the file anew (a rename) removes for the sandboxes already running, and its temp file
 * would sit beside it, where agents read. The underscore keeps it apart from the owners' folders.
 */
export const secretsPath = () =>
	join(factorySecretsDir(), "engine_secrets.json");

/** Where the tokens were before: moved to secretsPath on the first read. */
const legacySecretsPath = () => join(home(), "secrets.json");

/** What no command or agent shell of a run reads: the engine's tokens, the chat's, and every project's secret values. */
export const engineSecretPaths = () => [
	legacySecretsPath(),
	studioTokenPath(),
	factorySecretsDir(),
];

function moveLegacy(): void {
	if (!existsSync(legacySecretsPath()) || existsSync(secretsPath())) return;
	ensureFactorySecretsDir();
	renameSync(legacySecretsPath(), secretsPath());
}

function readFile(): Secrets {
	moveLegacy();
	try {
		return readJsonIfExists<Secrets>(secretsPath()) ?? {};
	} catch (error) {
		throw new Error(
			`${secretsPath()} is not valid JSON (${errorText(error)}); fix it, or delete it and run "openfabriq connect" again`,
		);
	}
}

/** The variable of a provider's key: OPENFABRIQ_PROVIDER_<ID>_API_KEY, its id in capitals and _ for - and . */
export const providerKeyVariable = (id: string) =>
	`OPENFABRIQ_PROVIDER_${id.toUpperCase().replaceAll(/[-.]/g, "_")}_API_KEY`;

/** A provider's key, saved under its id or, from the environment, under the id its variable names. */
export const providerKey = (secrets: Secrets, id: string): string | undefined =>
	(
		secrets.providers?.[id] ??
		Object.entries(secrets.providers ?? {}).find(
			([saved]) => providerKeyVariable(saved) === providerKeyVariable(id),
		)?.[1]
	)?.api_key;

export function readSecrets(env: NodeJS.ProcessEnv = process.env): Secrets {
	const secrets = readFile();
	for (const [service, key, name] of ENV) {
		const value = env[name];
		if (value)
			(secrets as Record<string, Record<string, string>>)[service] = {
				...(secrets[service] as Record<string, string> | undefined),
				[key]: value,
			};
	}
	for (const [name, value] of Object.entries(env)) {
		const id = /^OPENFABRIQ_PROVIDER_(.+)_API_KEY$/.exec(name)?.[1];
		if (!id || !value) continue;
		// The environment wins over the saved key it names, whatever that id's - or . became.
		const saved = Object.keys(secrets.providers ?? {}).find(
			(key) => providerKeyVariable(key) === name,
		);
		secrets.providers = {
			...secrets.providers,
			[saved ?? id.toLowerCase().replaceAll("_", "-")]: { api_key: value },
		};
	}
	// The environment's gateway comes whole: the saved key belongs to the saved gateway.
	if (env.OPENFABRIQ_CLAUDE_GATEWAY_URL)
		secrets.claude_gateway = {
			url: env.OPENFABRIQ_CLAUDE_GATEWAY_URL,
			...(env.OPENFABRIQ_CLAUDE_GATEWAY_KEY
				? { api_key: env.OPENFABRIQ_CLAUDE_GATEWAY_KEY }
				: {}),
		};
	return secrets;
}

/** Merges one service's secrets into the file, readable and writable by the user only; undefined removes them. */
export function writeSecrets<K extends keyof Secrets>(
	service: K,
	values: Secrets[K],
): void {
	const secrets = { ...readFile(), [service]: values };
	ensureFactorySecretsDir();
	writeFileAtomic(
		secretsPath(),
		`${JSON.stringify(secrets, null, 2)}\n`,
		0o600,
	);
}
