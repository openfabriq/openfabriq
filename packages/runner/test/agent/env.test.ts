import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import {
	claudeLogin,
	credentialFreeEnv,
	gatewayProblem,
	hideSecrets,
	prepareClaudeAuth,
} from "../../src/agent/env.js";
import { readSecrets, writeSecrets } from "../../src/state/secrets.js";

const engine = {
	PATH: "/usr/bin",
	CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-secret",
	GH_TOKEN: "ghp-secret",
};

it("gives Claude Code the engine's Claude login from the environment, and nothing else of the engine", () => {
	const agent = credentialFreeEnv({ name: "T", email: "t@example.com" });
	expect(agent.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
	const claude = prepareClaudeAuth(agent, engine);
	expect(claude).toEqual({
		env: { ...agent, CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-secret" },
	});
	expect(claude.env.GH_TOKEN).toBeUndefined();
});

it("leaves the agent's environment as it is without a token: Claude Code uses its own login", () => {
	const agent = { PATH: "/usr/bin" };
	expect(prepareClaudeAuth(agent, { PATH: "/usr/bin" }).env).toBe(agent);
});

it("points Claude Code at the engine's own config folder when its login lives in a custom CLAUDE_CONFIG_DIR", () => {
	const agent = credentialFreeEnv({ name: "T", email: "t@example.com" });
	expect(agent.CLAUDE_CONFIG_DIR).toBeUndefined();
	expect(
		prepareClaudeAuth(agent, {
			PATH: "/usr/bin",
			CLAUDE_CONFIG_DIR: "/srv/claude",
		}).env,
	).toEqual({ ...agent, CLAUDE_CONFIG_DIR: "/srv/claude" });
});

it("keeps the API key out of every environment: a helper reads it from the engine's secrets folder, and it wins over a token", () => {
	vi.stubEnv("OPENFABRIQ_HOME", mkdtempSync(join(tmpdir(), "openfabriq-")));
	const agent = credentialFreeEnv({ name: "T", email: "t@example.com" });
	const claude = prepareClaudeAuth(agent, {
		...engine,
		ANTHROPIC_API_KEY: "sk-ant-api-secret",
	});
	const path = join(
		process.env.OPENFABRIQ_HOME ?? "",
		"secrets/anthropic_api_key",
	);
	vi.unstubAllEnvs();
	expect(claude).toEqual({ env: agent, apiKeyHelper: `cat '${path}'` });
	expect(readFileSync(path, "utf8")).toBe("sk-ant-api-secret");
	expect(statSync(path).mode & 0o777).toBe(0o600);
});

it("names the credential the runs use, and the token left unused", () => {
	expect(claudeLogin({})).toBe("Claude: this machine's Claude Code login");
	expect(claudeLogin({ CLAUDE_CODE_OAUTH_TOKEN: "t" })).toBe(
		"Claude: the subscription of CLAUDE_CODE_OAUTH_TOKEN",
	);
	expect(claudeLogin({ ANTHROPIC_API_KEY: "k" })).toBe(
		"Claude: the API key of ANTHROPIC_API_KEY, billed per token",
	);
	expect(
		claudeLogin({ ANTHROPIC_API_KEY: "k", CLAUDE_CODE_OAUTH_TOKEN: "t" }),
	).toContain("CLAUDE_CODE_OAUTH_TOKEN is not used");
});

it("sends Claude Code through the operator's gateway: its key replaces the Claude credential, out of every environment", () => {
	vi.stubEnv("OPENFABRIQ_HOME", mkdtempSync(join(tmpdir(), "openfabriq-")));
	const agent = { PATH: "/usr/bin" };
	const gateway = { url: "https://llm.example.com", api_key: "gw-secret" };
	const claude = prepareClaudeAuth(agent, engine, gateway);
	const path = join(
		process.env.OPENFABRIQ_HOME ?? "",
		"secrets/claude_gateway_key",
	);
	vi.unstubAllEnvs();
	expect(claude).toEqual({
		env: { PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://llm.example.com" },
		apiKeyHelper: `cat '${path}'`,
	});
	expect(readFileSync(path, "utf8")).toBe("gw-secret");
	expect(claudeLogin(engine, gateway)).toBe(
		"Claude: the gateway https://llm.example.com, with its key",
	);
});

it("sends the Claude login to a gateway without a key, and says so", () => {
	const gateway = { url: "https://llm.example.com" };
	expect(prepareClaudeAuth({}, engine, gateway).env).toEqual({
		ANTHROPIC_BASE_URL: "https://llm.example.com",
		CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-secret",
	});
	expect(claudeLogin(engine, gateway)).toBe(
		"Claude: the subscription of CLAUDE_CODE_OAUTH_TOKEN, through the gateway https://llm.example.com",
	);
});

it("refuses a gateway whose URL the agents would read a secret in, or that a credential would reach in clear", () => {
	for (const gateway of [
		{ url: "https://u:p@llm.example.com" },
		{ url: "https://llm.example.com/?token=t" },
		{ url: "http://10.0.0.5:4000", api_key: "k" },
		{ url: "http://10.0.0.5:4000" },
		{ url: "ftp://llm.example.com" },
	])
		expect(() => prepareClaudeAuth({}, engine, gateway)).toThrow(/gateway/);
	expect(
		gatewayProblem({ url: "http://localhost:4000", api_key: "k" }),
	).toBeUndefined();
});

it("reads the gateway from the engine's variables, which win over the file, saved key included", () => {
	vi.stubEnv("OPENFABRIQ_HOME", mkdtempSync(join(tmpdir(), "openfabriq-")));
	writeSecrets("claude_gateway", {
		url: "https://file.example.com",
		api_key: "f",
	});
	expect(readSecrets({}).claude_gateway).toEqual({
		url: "https://file.example.com",
		api_key: "f",
	});
	expect(
		readSecrets({ OPENFABRIQ_CLAUDE_GATEWAY_URL: "https://env.example.com" })
			.claude_gateway,
	).toEqual({ url: "https://env.example.com" });
	expect(
		readSecrets({
			OPENFABRIQ_CLAUDE_GATEWAY_URL: "https://env.example.com",
			OPENFABRIQ_CLAUDE_GATEWAY_KEY: "e",
		}).claude_gateway,
	).toEqual({ url: "https://env.example.com", api_key: "e" });
	vi.unstubAllEnvs();
});

it("hides each secret's value behind its name, the longer value first, and leaves short values", () => {
	const secrets = {
		DATABASE_URL: "postgres://u:hunter2@db/app",
		PASSWORD: "hunter2",
		PIN: "42",
	};
	expect(
		hideSecrets(
			"DATABASE_URL=postgres://u:hunter2@db/app\nPASSWORD=hunter2\n42 tests passed",
			secrets,
		),
	).toBe("DATABASE_URL=<DATABASE_URL>\nPASSWORD=<PASSWORD>\n42 tests passed");
});

it("keeps the studio's password from agents and commands", () => {
	vi.stubEnv("OPENFABRIQ_STUDIO_PASSWORD", "correct horse battery staple");
	vi.stubEnv("OPENFABRIQ_STUDIO_URL", "https://factory.example.com");
	const env = credentialFreeEnv({ name: "T", email: "t@example.com" });
	vi.unstubAllEnvs();
	expect(env.OPENFABRIQ_STUDIO_PASSWORD).toBeUndefined();
	expect(JSON.stringify(env)).not.toContain("correct horse");
});
