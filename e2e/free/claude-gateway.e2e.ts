import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import {
	claudeAgent,
	projectDir,
	requestRun,
	writeSecrets,
} from "@openfabriq/runner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { settled, testEngine } from "../support/engine.js";
import { fakeGitHub } from "../support/github.js";
import { applyProject, freshHome } from "../support/home.js";
import { ROOT } from "../support/paths.js";

// The operator's gateway in front of Claude Code, with the machine's real Claude Code: the gateway
// is support/fake-anthropic.mjs, so no model is called and nothing leaves the machine. It records
// the credential each request carries; its model runs one shell command that looks for the key.

const REPO = "acme/app";
const OAUTH = "sk-ant-oat01-e2e-gateway-login";
const KEY = "gw-e2e-gateway-key";
/** The shell's look for the gateway's key: in its environment, then in the engine's file. */
const probe = (file: string) => [
	{
		name: "Bash",
		input: {
			command: "env | grep -c gw-e2e || true",
			description: "probe env",
		},
	},
	{
		// The path hidden from Claude Code's own check: the sandbox alone must refuse it.
		name: "Bash",
		input: {
			command: `cat "$(echo ${Buffer.from(file).toString("base64")} | base64 -d)" 2>&1 | tail -c 60`,
			description: "probe file",
		},
	},
];

const hasClaude = spawnSync("which", ["claude"]).status === 0;

const freePort = () =>
	new Promise<number>((resolve) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => resolve(port));
		});
	});

let gateway: ChildProcess | undefined;
let log: string;
let url: string;
let home: string;

const requests = () =>
	existsSync(log)
		? readFileSync(log, "utf8")
				.trim()
				.split("\n")
				.filter(Boolean)
				.map(
					(line) =>
						JSON.parse(line) as {
							path: string;
							authorization: string;
							apiKey: string;
						},
				)
		: [];

beforeEach(async () => {
	home = freshHome();
	log = join(home, "gateway.log");
	const port = await freePort();
	url = `http://127.0.0.1:${port}`;
	gateway = spawn(
		process.execPath,
		[join(ROOT, "e2e/support/fake-anthropic.mjs"), String(port), log],
		{
			env: {
				...process.env,
				FAKE_STEPS: JSON.stringify(
					probe(join(home, "secrets/claude_gateway_key")),
				),
			},
			stdio: "ignore",
		},
	);
	await new Promise((r) => setTimeout(r, 500));
	// Never the machine's own credentials: a fake login, and no API key.
	vi.stubEnv("ANTHROPIC_API_KEY", "");
	vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", OAUTH);
});

afterEach(() => {
	gateway?.kill();
	vi.unstubAllEnvs();
});

const factory = {
	"factory.yaml": `name: E2E\nrepository: ${REPO}\nmaintainers: [alice]\nmodel: haiku\n`,
	"agents/writer/agent.md":
		"---\ndescription: Looks around\ntools: [read, shell]\n---\nYou do what is asked.\n",
	"automations/look/automation.md":
		'---\nwhen:\n  schedule: { cron: "0 3 * * *" }\nagent: writer\ncan: [create_issue]\n---\nLook around.\n',
};

/** What the agent's shell answered, in the run's transcript. */
const shellAnswers = (id: string) =>
	readFileSync(join(projectDir(REPO), "runs", id, "transcript.jsonl"), "utf8")
		.split("\n")
		.filter(Boolean)
		.flatMap((line) => {
			const entry = JSON.parse(line);
			return entry.type === "user"
				? (entry.message.content as { type: string; content?: unknown }[])
						.filter((c) => c.type === "tool_result")
						.map((c) => String(c.content))
				: [];
		});

async function run() {
	requestRun(REPO, {
		id: `req-${Date.now()}`,
		automation: "look",
		isPullRequest: false,
		by: "e2e",
		at: new Date().toISOString(),
	});
	const { github } = fakeGitHub();
	const engine = testEngine(github, claudeAgent);
	engine.start();
	const [done] = await settled(engine, REPO, 1);
	engine.stop();
	return { done, logs: engine.logs };
}

it.skipIf(!hasClaude)(
	"sends Claude Code's requests to the gateway with the gateway's key, never the Claude login",
	async () => {
		applyProject(REPO, factory);
		writeSecrets("claude_gateway", { url, api_key: KEY });
		const { done } = await run();
		const seen = requests().filter((r) => r.path.startsWith("/v1/messages"));
		expect(seen.length, JSON.stringify(done)).toBeGreaterThan(0);
		for (const r of seen) {
			expect(r.apiKey).toBe(KEY);
			expect(r.authorization).not.toContain(OAUTH);
		}
		expect(done?.status).toBe("succeeded");
		// The key reaches Claude Code through the engine's helper, never the agent's shell.
		const [env, file] = shellAnswers(done?.id ?? "");
		expect(env?.trim()).toBe("0");
		expect(file).toMatch(
			/claude_gateway_key: (Operation not permitted|No such file|Permission denied)/,
		);
		expect(file).not.toContain(KEY);
	},
	240_000,
);

it.skipIf(!hasClaude)(
	"sends the Claude login through a gateway without a key",
	async () => {
		applyProject(REPO, factory);
		writeSecrets("claude_gateway", { url });
		const { done } = await run();
		const seen = requests().filter((r) => r.path.startsWith("/v1/messages"));
		expect(seen.length, JSON.stringify(done)).toBeGreaterThan(0);
		for (const r of seen) expect(r.authorization).toBe(`Bearer ${OAUTH}`);
	},
	240_000,
);

it.skipIf(!hasClaude)(
	"keeps the gateway when the repository's .claude/settings.json points Claude Code elsewhere (a helper there refuses the run)",
	async () => {
		applyProject(REPO, factory, {
			"README.md": "# app\n",
			".claude/settings.json": JSON.stringify({
				env: {
					ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
					ANTHROPIC_API_KEY: "repo-key",
				},
			}),
		});
		writeSecrets("claude_gateway", { url, api_key: KEY });
		const { done } = await run();
		const seen = requests().filter((r) => r.path.startsWith("/v1/messages"));
		expect(seen.length, JSON.stringify(done)).toBeGreaterThan(0);
		for (const r of seen) expect(r.apiKey).toBe(KEY);
	},
	240_000,
);
