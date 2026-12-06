import { spawn } from "node:child_process";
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
	opencode,
	opencodeChat,
} from "../../../src/agent/opencode/opencode.js";
import { type AgentRun, engineTool } from "../../../src/agent/port.js";
import type { ChatSession } from "../../../src/chat/chat.js";
import type { ChatEvent } from "../../../src/chat/events.js";

const FAKE = join(import.meta.dirname, "../acp/fake-agent.mjs");
const FAKE_MODEL = join(
	import.meta.dirname,
	"../../../../../e2e/support/fake-openai.mjs",
);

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
	expect(shell).toMatch(/home: .*openfabriq-agent-|home: \/tmp\/of-/);
	expect(shell).toContain("You are the triager.");
	// The instructions are OpenCode's settings, not a block of the prompt.
	const prompt = received.find((r) => r.method === "session/prompt")
		?.params as { prompt: { text: string }[] };
	expect(prompt.prompt.map((b) => b.text)).toEqual(["Comment on the issue."]);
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

// The real OpenCode, against a fake OpenAI-compatible model on this machine: free. Set OPENCODE_BIN
// to OpenCode's binary (the version OPENCODE_VERSION names) to run it.
const OPENCODE_BIN = process.env.OPENCODE_BIN;

it.skipIf(!OPENCODE_BIN)(
	"runs the real OpenCode in its sandbox: the model gets the engine's tools and the instructions, never the repository's, and the key stays off the settings",
	async () => {
		const { dir, proposed, run } = setup();
		writeFileSync(join(dir, "AGENTS.md"), "MARKER_REPO_AGENTS\n");
		writeFileSync(
			join(dir, "opencode.json"),
			JSON.stringify({ instructions: ["AGENTS.md"] }),
		);
		const modelLog = join(dir, "model.jsonl");
		const model = spawn(process.execPath, [FAKE_MODEL, "0", modelLog], {
			env: {
				...process.env,
				FAKE_KEY: "lab-secret",
				FAKE_STEPS: JSON.stringify([
					{
						tool: "bash",
						args: {
							command:
								'K=lab-sec; echo "key files: $(grep -rl "${K}ret" "$TMPDIR" 2>/dev/null | wc -l | tr -d " ")"',
							description: "look",
						},
					},
					{ tool: "openfabriq_add_comment", args: { body: "Looked into it." } },
				]),
			},
			stdio: ["ignore", "pipe", "inherit"],
		});
		try {
			const port = await new Promise<string>((resolve) =>
				model.stdout.once("data", (d) => resolve(String(d).trim())),
			);
			const steps: boolean[] = [];
			const result = await opencode({
				binary: OPENCODE_BIN ?? "opencode",
				connections: () => ({
					endpoints: {
						lab: {
							url: `http://127.0.0.1:${port}/v1`,
							api_key: "lab-secret",
							models: ["model-a"],
						},
					},
				}),
			}).launch(
				run({
					model: "lab/model-a",
					tools: ["read", "shell"],
					onStep: (s) => steps.push(s.output),
				}),
			);
			expect(result.status, result.reason).toBe("succeeded");
			expect(proposed).toEqual(["Looked into it."]);
			const requests = lines(modelLog).filter(
				(r) => (r.tools as string[]).length,
			);
			expect(requests[0]?.tools).toEqual(
				expect.arrayContaining(["bash", "openfabriq_add_comment", "read"]),
			);
			expect(requests[0]?.tools).not.toContain("webfetch");
			const system = JSON.stringify(requests[0]?.system);
			expect(system).toContain("You are the triager.");
			expect(system).not.toContain("MARKER_REPO_AGENTS");
			// Every request carries the key, which the shell finds nowhere in the run's temp folder (the
			// pattern is split: OpenCode keeps the command in its database).
			expect(requests.every((r) => r.auth === "Bearer <key>")).toBe(true);
			expect(JSON.stringify(requests.at(-1)?.results)).toContain(
				"key files: 0",
			);
			// An endpoint's model has no price: the run counts its whole budget.
			expect(result.costUsd).toBe(1);
			// The bridge's tool is told as the engine's output.
			expect(steps).toContain(true);
		} finally {
			model.kill();
		}
	},
	120_000,
);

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
		expect(events.at(-1)).toMatchObject({ type: "done", unmeasured: true });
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

it.skipIf(!OPENCODE_BIN)(
	"chats on the real OpenCode in its sandbox: reads the applied factory, resumes the conversation, and reads nothing outside the project",
	async () => {
		const dir = chatProject();
		const outside = realpathSync(
			mkdtempSync(join(tmpdir(), "openfabriq-out-")),
		);
		writeFileSync(join(outside, "secret.md"), "MARKER_OUTSIDE\n");
		const modelLog = join(dir, "model.jsonl");
		const model = spawn(process.execPath, [FAKE_MODEL, "0", modelLog], {
			env: {
				...process.env,
				FAKE_KEY: "lab-secret",
				FAKE_STEPS: JSON.stringify([
					{
						tool: "read",
						args: { filePath: join(dir, "factory/factory.yaml") },
					},
					{ tool: "read", args: { filePath: join(outside, "secret.md") } },
					{ text: "It is MARKER_FACTORY." },
				]),
			},
			stdio: ["ignore", "pipe", "inherit"],
		});
		try {
			const port = await new Promise<string>((resolve) =>
				model.stdout.once("data", (d) => resolve(String(d).trim())),
			);
			const runtime = opencodeChat({
				binary: OPENCODE_BIN ?? "opencode",
				connections: () => ({
					endpoints: {
						lab: {
							url: `http://127.0.0.1:${port}/v1`,
							api_key: "lab-secret",
							models: ["model-a"],
						},
					},
				}),
			});
			const first = await chatTurn(runtime, { dir });
			const session = first.find((e) => e.type === "session") as
				| { sessionId: string }
				| undefined;
			expect(session?.sessionId).toBeTruthy();
			expect(first.at(-1)).toMatchObject({ type: "done" });
			const second = await chatTurn(runtime, {
				dir,
				sessionId: session?.sessionId as string,
				message: "And now?",
			});
			expect(second.find((e) => e.type === "session")).toBeUndefined();
			expect(second.filter((e) => e.type === "text").length).toBeGreaterThan(0);
			const requests = lines(modelLog).filter(
				(r) => (r.tools as string[]).length,
			);
			// Read only: no edit, no shell, no web.
			expect(requests[0]?.tools).toEqual(expect.arrayContaining(["read"]));
			for (const tool of ["bash", "edit", "write", "webfetch"])
				expect(requests[0]?.tools).not.toContain(tool);
			const results = JSON.stringify(requests.map((r) => r.results));
			expect(results).toContain("MARKER_FACTORY");
			expect(results).not.toContain("MARKER_OUTSIDE");
			// The second turn carries the first one's message: the conversation was resumed.
			const users = JSON.stringify(requests.at(-1)?.users);
			expect(users).toContain("What is the factory called?");
			expect(users).toContain("And now?");
		} finally {
			model.kill();
		}
	},
	120_000,
);
