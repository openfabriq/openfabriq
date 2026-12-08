import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Factory, loadFactory } from "@openfabriq/core";
import { expect, it } from "vitest";
import { z } from "zod";
import type { Connections } from "../../../src/agent/opencode/config.js";
import {
	OPENCODE_VERSION,
	openCodeRipgrep,
	opencode,
	opencodeChat,
} from "../../../src/agent/opencode/opencode.js";
import { type AgentRun, engineTool } from "../../../src/agent/port.js";
import type { ChatSession } from "../../../src/chat/chat.js";
import type { ChatEvent } from "../../../src/chat/events.js";

const FAKE = join(import.meta.dirname, "../acp/fake-agent.mjs");

function setup() {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "openfabriq-oc-")));
	const proposed: string[] = [];
	const comment = engineTool({
		name: "add_comment",
		description: "Comment on the issue.",
		schema: { body: z.string() },
		run: async ({ body }) => {
			proposed.push(body);
			return { text: "Recorded." };
		},
	});
	const run = (more: Partial<AgentRun> = {}): AgentRun => ({
		runtime: "opencode",
		prompt: "Comment on the issue.",
		instructions: "You are the triager.",
		cwd: dir,
		model: "mistral/mistral-large-latest",
		tools: ["read"],
		network: [],
		outputs: { tools: [comment], propose: () => {} },
		budgetUsd: 1,
		timeoutMs: 60_000,
		env: { PATH: process.env.PATH ?? "" },
		transcript: join(dir, "transcript.jsonl"),
		...more,
	});
	return { dir, proposed, run };
}

const lines = (file: string) =>
	existsSync(file)
		? readFileSync(file, "utf8")
				.trim()
				.split("\n")
				.map((l) => JSON.parse(l) as Record<string, unknown>)
		: [];

it("starts OpenCode with settings of the run's own, then takes the provider's key out of them once the session started", async () => {
	const { dir, run } = setup();
	const log = join(dir, "fake.jsonl");
	// The fake ACP agent stands for OpenCode: it reads the settings at each step.
	const binary = join(dir, "opencode");
	writeFileSync(
		binary,
		`#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE)}\n`,
	);
	chmodSync(binary, 0o755);
	const result = await opencode({
		binary,
		connections: () => ({ providers: { mistral: { api_key: "m-secret" } } }),
		sandbox: false,
	}).launch(
		run({
			env: {
				PATH: process.env.PATH ?? "",
				FAKE_ACP: JSON.stringify({
					turns: [
						[
							{
								shell:
									'grep -c m-secret "$OPENCODE_CONFIG"; echo "home: $HOME"; cat "$(dirname "$OPENCODE_CONFIG")/../instructions.md"',
							},
						],
					],
				}),
				FAKE_ACP_LOG: log,
			},
		}),
	);
	expect(result.status, result.reason).toBe("succeeded");
	const received = lines(log);
	const shell = String(received.find((r) => r.shell)?.shell);
	// The key is gone from the file the agent's shell reads; OpenCode keeps what it read.
	expect(shell).toMatch(/^0\n/);
	expect(shell).toMatch(/home: .*\/of-[0-9a-z]+\//);
	expect(shell).toContain("You are the triager.");
	// The instructions are OpenCode's settings, not a block of the prompt.
	const prompt = received.find((r) => r.method === "session/prompt")
		?.params as { prompt: { text: string }[] };
	expect(prompt.prompt.map((b) => b.text)).toEqual(["Comment on the issue."]);
});

it("lets the agent read its skills' other files, outside the worktree, as Claude Code does", async () => {
	const { dir, run } = setup();
	const log = join(dir, "fake.jsonl");
	const binary = join(dir, "opencode");
	writeFileSync(
		binary,
		`#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE)}\n`,
	);
	chmodSync(binary, 0o755);
	const skills = join(dir, "built");
	mkdirSync(join(skills, "skills", "notes"), { recursive: true });
	writeFileSync(join(skills, "skills", "notes", "SKILL.md"), "Notes.\n");
	const result = await opencode({
		binary,
		connections: () => ({ providers: { mistral: { api_key: "m-secret" } } }),
		sandbox: false,
	}).launch(
		run({
			skills,
			env: {
				PATH: process.env.PATH ?? "",
				FAKE_ACP: JSON.stringify({
					turns: [[{ shell: 'cat "$OPENCODE_CONFIG"' }]],
				}),
				FAKE_ACP_LOG: log,
			},
		}),
	);
	expect(result.status, result.reason).toBe("succeeded");
	const shell = String(lines(log).find((r) => r.shell)?.shell);
	const config = JSON.parse(shell.slice(shell.indexOf("{")));
	const allowed = Object.entries(config.permission.external_directory)
		.filter(([, action]) => action === "allow")
		.map(([path]) => path);
	expect(allowed).toEqual([expect.stringMatching(/\/skills\/\*\*$/)]);
	expect(config.skills.paths).toEqual([
		allowed[0]?.replace(/\/\*\*$/, "/skills"),
	]);
});

it("fails the run with what is missing when the model's provider is not connected", async () => {
	const { run } = setup();
	const result = await opencode({
		binary: "/no/opencode",
		connections: (): Connections => ({}),
		sandbox: false,
	}).launch(run());
	expect(result).toMatchObject({
		status: "failed",
		reason: expect.stringContaining(
			'run "openfabriq connect provider mistral"',
		),
		costUsd: 0,
	});
});

// The real OpenCode: e2e/conformance/opencode.e2e.ts.

/** A project's folder for the chat: its clone, applied factory and runs. */
function chatProject() {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "openfabriq-occhat-")));
	for (const name of ["repo", "factory", "runs"]) mkdirSync(join(dir, name));
	writeFileSync(join(dir, "factory/factory.yaml"), "name: MARKER_FACTORY\n");
	return dir;
}

const chatFactory = loadFactory({
	"factory.yaml":
		"name: F\nrepository: acme/app\nmaintainers: [alice]\nruntime: opencode\nmodel: lab/model-a\n",
}).factory as Factory;

async function chatTurn(
	runtime: ReturnType<typeof opencodeChat>,
	more: Partial<ChatSession> & { dir: string },
) {
	const events: ChatEvent[] = [];
	for await (const event of runtime.turn({
		repository: "acme/app",
		factory: chatFactory,
		message: "What is the factory called?",
		model: "lab/model-a",
		instructions: "You are the chat.",
		tools: [],
		costBefore: 0,
		abort: new AbortController(),
		...more,
	}))
		events.push(event);
	return events;
}

it("chats on OpenCode read only, in the clone, with the factory and the runs open to read and its conversations kept in the project", async () => {
	const dir = chatProject();
	const log = join(dir, "fake.jsonl");
	const binary = join(dir, "opencode");
	writeFileSync(
		binary,
		`#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE)}\n`,
	);
	chmodSync(binary, 0o755);
	process.env.FAKE_ACP = JSON.stringify({
		turns: [
			[
				{
					shell:
						'grep -c l-secret "$OPENCODE_CONFIG"; echo "data: $XDG_DATA_HOME"; cat "$OPENCODE_CONFIG"',
				},
			],
		],
	});
	process.env.FAKE_ACP_LOG = log;
	try {
		const events = await chatTurn(
			opencodeChat({
				binary,
				connections: () => ({
					endpoints: {
						lab: {
							url: "http://10.0.0.5:8000/v1",
							api_key: "l-secret",
							models: ["model-a"],
						},
					},
				}),
				sandbox: false,
			}),
			{ dir },
		);
		// Unpriced, and the model said nothing: the turn spent nothing.
		expect(events.at(-1)).toMatchObject({ type: "done", costUsd: 0 });
	} finally {
		delete process.env.FAKE_ACP;
		delete process.env.FAKE_ACP_LOG;
	}
	const received = lines(log);
	const shell = String(received.find((r) => r.shell)?.shell);
	expect(shell).toMatch(/^0\n/);
	expect(shell).toContain(`data: ${join(dir, "chat-runtime/opencode")}`);
	const config = JSON.parse(shell.slice(shell.indexOf("{")));
	expect(config.permission).toMatchObject({
		"*": "deny",
		read: "allow",
		external_directory: {
			"*": "deny",
			[join(dir, "factory/**")]: "allow",
			[join(dir, "runs/**")]: "allow",
		},
	});
	expect(config.permission).not.toHaveProperty("bash");
	expect(config.permission).not.toHaveProperty("edit");
	const created = received.find((r) => r.method === "session/new")?.params as {
		cwd: string;
	};
	expect(created.cwd).toBe(join(dir, "repo"));
});

it("the engine's image installs the OpenCode the engine was tried on", () => {
	const dockerfile = readFileSync(
		join(import.meta.dirname, "../../../../../docker/Dockerfile"),
		"utf8",
	);
	expect(dockerfile).toContain(`ARG OPENCODE_VERSION=${OPENCODE_VERSION}`);
});

it("finds the ripgrep OpenCode downloaded, in its cache or, before 1.19, in its data folder", () => {
	const cache = mkdtempSync(join(tmpdir(), "openfabriq-cache-"));
	const data = mkdtempSync(join(tmpdir(), "openfabriq-data-"));
	expect(openCodeRipgrep(cache, data)).toBeUndefined();
	const old = join(data, "opencode", "bin", "rg");
	mkdirSync(join(data, "opencode", "bin"), { recursive: true });
	writeFileSync(old, "");
	expect(openCodeRipgrep(cache, data)).toBe(old);
	const current = join(cache, "opencode", "bin", "rg");
	mkdirSync(join(cache, "opencode", "bin"), { recursive: true });
	writeFileSync(current, "");
	expect(openCodeRipgrep(cache, data)).toBe(current);
});
