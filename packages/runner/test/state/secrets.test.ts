import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, expect, it } from "vitest";
import { credentialFreeEnv } from "../../src/agent/env.js";
import { factorySecretsDir } from "../../src/state/factory-secrets.js";
import { home } from "../../src/state/projects.js";
import {
	engineSecretPaths,
	providerKey,
	providerKeyVariable,
	readSecrets,
	secretsPath,
	writeSecrets,
} from "../../src/state/secrets.js";

beforeEach(() => {
	process.env.OPENFABRIQ_HOME = join(
		mkdtempSync(join(tmpdir(), "openfabriq-home-")),
		"not-yet",
	);
});

it("writes secrets readable by the user only, and lets variables win", () => {
	writeSecrets("slack", { bot_token: "xoxb-file" });
	writeSecrets("sentry", { token: "sntryu-file", url: "https://sentry.io" });
	expect(statSync(secretsPath()).mode & 0o777).toBe(0o600);
	expect(readSecrets({})).toEqual({
		slack: { bot_token: "xoxb-file" },
		sentry: { token: "sntryu-file", url: "https://sentry.io" },
	});
	expect(
		readSecrets({
			OPENFABRIQ_SLACK_BOT_TOKEN: "xoxb-env",
			OPENFABRIQ_SENTRY_TOKEN: "sntryu-env",
		}),
	).toEqual({
		slack: { bot_token: "xoxb-env" },
		sentry: { token: "sntryu-env", url: "https://sentry.io" },
	});
});

it("takes a model provider's key from OPENFABRIQ_PROVIDER_<ID>_API_KEY, over the file", () => {
	writeSecrets("providers", {
		openai: { api_key: "file" },
		mistral: { api_key: "m" },
	});
	expect(
		readSecrets({
			OPENFABRIQ_PROVIDER_OPENAI_API_KEY: "env",
			OPENFABRIQ_PROVIDER_FIREWORKS_AI_API_KEY: "fw",
		}).providers,
	).toEqual({
		openai: { api_key: "env" },
		mistral: { api_key: "m" },
		"fireworks-ai": { api_key: "fw" },
	});
});

it("names a variable a shell can set for an id with a dot, which wins over the saved key", () => {
	expect(providerKeyVariable("wafer.ai")).toBe(
		"OPENFABRIQ_PROVIDER_WAFER_AI_API_KEY",
	);
	const fromEnv = readSecrets({ OPENFABRIQ_PROVIDER_WAFER_AI_API_KEY: "env" });
	expect(providerKey(fromEnv, "wafer.ai")).toBe("env");
	writeSecrets("providers", { "wafer.ai": { api_key: "file" } });
	expect(providerKey(readSecrets({}), "wafer.ai")).toBe("file");
	const both = readSecrets({ OPENFABRIQ_PROVIDER_WAFER_AI_API_KEY: "env" });
	expect(providerKey(both, "wafer.ai")).toBe("env");
});

it("names the file when it is not valid JSON, and leaves no temporary file", () => {
	writeSecrets("sentry", { token: "sntryu-file" });
	expect(readdirSync(dirname(secretsPath()))).toEqual(["engine_secrets.json"]);
	writeFileSync(secretsPath(), '{"sentry": {"token": "sntryu-');
	expect(() => readSecrets({})).toThrow(`${secretsPath()} is not valid JSON`);
});

it("keeps the tokens in the folder every sandbox denies whole, and moves them there from the old file", () => {
	expect(dirname(secretsPath())).toBe(factorySecretsDir());
	expect(engineSecretPaths()).toContain(factorySecretsDir());
	mkdirSync(home(), { recursive: true });
	const legacy = join(home(), "secrets.json");
	writeFileSync(legacy, '{"sentry": {"token": "sntryu-old"}}');
	expect(readSecrets({}).sentry).toEqual({ token: "sntryu-old" });
	expect(existsSync(legacy)).toBe(false);
	expect(statSync(factorySecretsDir()).mode & 0o777).toBe(0o700);
});

it("never gives an agent the engine's, Slack's, Linear's or Sentry's variables", () => {
	const saved = { ...process.env };
	Object.assign(process.env, {
		OPENFABRIQ_SLACK_APP_TOKEN: "xapp-secret",
		OPENFABRIQ_LINEAR_API_KEY: "lin-secret",
		SLACK_BOT_TOKEN: "xoxb-secret",
		LINEAR_API_KEY: "lin-secret-2",
		OPENFABRIQ_SENTRY_TOKEN: "sntryu-secret",
		SENTRY_AUTH_TOKEN: "sntryu-secret-2",
		GH_TOKEN: "ghp-secret",
		STRIPE_SECRET_KEY: "sk-secret",
		DATABASE_URL: "postgres://localhost/secret",
		REDIS: "redis://default:secret@cache:6379",
	});
	try {
		const env = credentialFreeEnv({ name: "T", email: "t@example.com" });
		expect(Object.values(env).join("\n")).not.toMatch(/secret/);
		expect(env.PATH).toBe(process.env.PATH);
	} finally {
		for (const key of Object.keys(process.env))
			if (!(key in saved)) delete process.env[key];
	}
});
