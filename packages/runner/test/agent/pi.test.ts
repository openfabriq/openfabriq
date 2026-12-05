import { spawn } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai/models";
import {
	type FauxResponseStep,
	fauxAssistantMessage,
	fauxProvider,
	fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { canonicalPath } from "../../src/agent/guard.js";
import {
	fileCredentials,
	insideWorktree,
	piLauncher,
} from "../../src/agent/pi.js";
import {
	type AgentRun,
	engineTool,
	type ToolAnswer,
} from "../../src/agent/port.js";
import type { Proposal } from "../../src/agent/proposals.js";
import { killGroups } from "../../src/workspace/sandboxed-commands.js";

const worktree = () =>
	realpathSync(mkdtempSync(join(tmpdir(), "openfabriq-pi-test-")));

/** A launcher whose model answers what `steps` say, priced like a small model so a budget counts. */
function scripted(steps: FauxResponseStep[]) {
	const faux = fauxProvider({
		models: [
			{
				id: "faux-1",
				cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
			},
		],
	});
	faux.setResponses(steps);
	return piLauncher({
		models: () => {
			const models = createModels();
			models.setProvider(faux.provider);
			return models;
		},
	});
}

const call = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
	fauxAssistantMessage(fauxToolCall(name, args), { stopReason: "toolUse" });

/** A run of the faux model in a fresh worktree, with the add_comment output. */
function runIn(cwd: string, change: Partial<AgentRun> = {}) {
	const proposals: Proposal[] = [];
	const run: AgentRun = {
		prompt: "Do the work.",
		instructions: "You work for openfabriq.",
		cwd,
		model: "faux/faux-1",
		tools: ["read", "edit"],
		network: [],
		outputs: {
			tools: [
				engineTool({
					name: "add_comment",
					description: "Post a comment on the issue.",
					schema: { body: z.string() },
					run: async ({ body }): Promise<ToolAnswer> => {
						proposals.push({ action: "add_comment", body });
						return { text: "Recorded." };
					},
				}),
			],
			propose: (p) => proposals.push(p),
		},
		budgetUsd: 5,
		timeoutMs: 60_000,
		env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
		transcript: join(cwd, "..", `${cwd.split("/").pop()}.jsonl`),
		...change,
	};
	return { run, proposals };
}

const lines = (file: string) =>
	readFileSync(file, "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));

describe("the file tools' guard", () => {
	it("keeps reads in the worktree and the folders it adds, writes in the worktree", () => {
		const cwd = worktree();
		const extra = worktree();
		const guard = insideWorktree(cwd, [extra]);
		expect(guard("read", { path: "src/a.ts" })).toBeUndefined();
		expect(guard("write", { path: join(cwd, "new/file.ts") })).toBeUndefined();
		expect(guard("read", { path: join(extra, "shot.png") })).toBeUndefined();
		expect(guard("write", { path: join(extra, "shot.png") })).toMatch(
			/outside the working directory/,
		);
		expect(guard("read", { path: "../elsewhere" })).toMatch(/outside/);
		expect(guard("edit", { path: "/etc/hosts" })).toMatch(/outside/);
		expect(guard("write", { path: ".claude/settings.json" })).toMatch(
			/settings file/,
		);
		expect(guard("bash", { command: "cat /etc/hosts" })).toBeUndefined();
	});

	it("follows links: one to ~/.ssh set in the worktree is refused", () => {
		const cwd = worktree();
		symlinkSync(join(homedir(), ".ssh"), join(cwd, "keys"));
		const guard = insideWorktree(cwd);
		expect(guard("read", { path: "keys/id_ed25519" })).toMatch(/outside/);
		expect(guard("write", { path: "keys/authorized_keys" })).toMatch(/outside/);
	});

	it("refuses a link that points nowhere yet: writing through it would create a file outside", () => {
		const cwd = worktree();
		const outside = worktree();
		symlinkSync(join(outside, "not-yet"), join(cwd, "planted"));
		expect(canonicalPath(join(cwd, "planted"))).toBeUndefined();
		expect(insideWorktree(cwd)("write", { path: "planted" })).toMatch(
			/outside/,
		);
		expect(canonicalPath(join(cwd, "a/b/new.ts"))).toBe(
			join(cwd, "a/b/new.ts"),
		);
	});
});

describe("a run on Pi", () => {
	it("writes in the worktree, proposes through the engine's tools, and goes back to work when the checks refuse", async () => {
		const cwd = worktree();
		const launch = scripted([
			call("write", { path: "hello.txt", content: "hi" }),
			call("add_comment", { body: "Created hello.txt." }),
			fauxAssistantMessage("Done."),
			call("write", { path: "hello.txt", content: "hello" }),
			fauxAssistantMessage("Fixed."),
		]);
		let afterTool = 0;
		const steps: string[] = [];
		const { run, proposals } = runIn(cwd, {
			stop: {
				check: async () =>
					readFileSync(join(cwd, "hello.txt"), "utf8") === "hello"
						? undefined
						: 'The check "greeting" failed: hello.txt must say hello.',
				afterTool: () => afterTool++,
			},
			onStep: (step) => steps.push(step.title),
		});
		const result = await launch(run);
		expect(result).toMatchObject({ status: "succeeded", turns: 5 });
		expect(result.costUsd).toBeGreaterThan(0);
		expect(result.tokens.output).toBeGreaterThan(0);
		expect(readFileSync(join(cwd, "hello.txt"), "utf8")).toBe("hello");
		expect(proposals).toEqual([
			{ action: "add_comment", body: "Created hello.txt." },
		]);
		expect(afterTool).toBe(3);
		expect(steps).toHaveLength(3);
		// The transcript the studio reads: Agent SDK lines, Pi's tools by Claude Code's names.
		const transcript = lines(run.transcript);
		const calls = transcript.flatMap((line) =>
			line.type === "assistant"
				? line.message.content
						.filter((b: { type: string }) => b.type === "tool_use")
						.map((b: { name: string }) => b.name)
				: [],
		);
		expect(calls).toEqual(["Write", "mcp__openfabriq__add_comment", "Write"]);
		expect(transcript.at(-1)).toMatchObject({
			type: "result",
			subtype: "success",
			num_turns: 5,
		});
	});

	it("refuses a file outside the worktree to the agent, which reads the reason", async () => {
		const cwd = worktree();
		symlinkSync(join(homedir(), ".ssh"), join(cwd, "keys"));
		const launch = scripted([
			call("read", { path: "keys/config" }),
			fauxAssistantMessage("Could not."),
		]);
		const { run } = runIn(cwd);
		expect(await launch(run)).toMatchObject({ status: "succeeded" });
		const result = lines(run.transcript).find(
			(line) => line.message?.content?.[0]?.type === "tool_result",
		);
		expect(JSON.stringify(result)).toMatch(/outside the working directory/);
	});

	it("checks an engine tool's arguments by its schema before it runs", async () => {
		const cwd = worktree();
		const launch = scripted([
			call("add_comment", {}),
			fauxAssistantMessage("Gave up."),
		]);
		const { run, proposals } = runIn(cwd);
		await launch(run);
		expect(proposals).toEqual([]);
	});

	it("stops at the budget, counted at each response", async () => {
		const cwd = worktree();
		const launch = scripted([
			call("read", { path: "README.md" }),
			call("read", { path: "README.md" }),
			fauxAssistantMessage("Never reached."),
		]);
		const { run } = runIn(cwd, { budgetUsd: 1e-9 });
		const result = await launch(run);
		expect(result).toMatchObject({
			status: "failed",
			reason: "stopped at the cost limit of 1e-9 USD (usd_per_run)",
			turns: 1,
		});
		expect(result.costUsd).toBeGreaterThan(1e-9);
	});

	it("stops at the time limit, whatever the agent waits for", async () => {
		const cwd = worktree();
		const launch = scripted([
			call("wait", {}),
			fauxAssistantMessage("Never reached."),
		]);
		const { run } = runIn(cwd, { timeoutMs: 300 });
		run.outputs.tools.push(
			engineTool({
				name: "wait",
				description: "Waits a long time.",
				schema: {},
				run: () =>
					new Promise((done) =>
						setTimeout(() => done({ text: "waited" }), 30_000),
					),
			}),
		);
		const started = Date.now();
		const result = await launch(run);
		expect(result).toMatchObject({
			status: "failed",
			reason: "stopped after 0 minutes (minutes_per_run)",
		});
		expect(Date.now() - started).toBeLessThan(10_000);
	});

	it("refuses what it cannot offer yet, before anything starts", async () => {
		const cwd = worktree();
		const { run } = runIn(cwd, {
			tools: ["read", "web"],
			plugin: join(cwd, "plugin"),
			mcp: { servers: {}, tools: {} } as unknown as NonNullable<
				AgentRun["mcp"]
			>,
		});
		const result = await scripted([])(run);
		expect(result).toMatchObject({
			status: "failed",
			reason:
				"faux/faux-1 runs through Pi, which cannot offer skills, the factory's MCP servers and the web tool yet: give this agent a model without a provider, like sonnet",
			costUsd: 0,
		});
	});

	it("fails with the provider's error when the model fails", async () => {
		const cwd = worktree();
		const launch = scripted([
			fauxAssistantMessage("", {
				stopReason: "error",
				errorMessage: "overloaded",
			}),
		]);
		const { run } = runIn(cwd);
		const result = await launch(run);
		expect(result.status).toBe("failed");
		expect(result.reason).toBeTruthy();
	});
});

describe("the end of a run", () => {
	it("kills the process groups its commands started, background ones included", async () => {
		const dir = worktree();
		const child = spawn("sh", ["-c", "sleep 60 & sleep 60"], {
			detached: true,
			stdio: "ignore",
		});
		const file = join(dir, "groups");
		// Ids that would name every process, or the engine's, are never killed.
		writeFileSync(file, `0\n1\n-1\n${process.pid}\n${child.pid}\n`);
		const exited = new Promise((done) => child.on("exit", done));
		killGroups(file);
		expect(await exited).toBeNull();
		expect(() => process.kill(-(child.pid as number), 0)).toThrow();
	});
});

describe("the engine's logins of providers", () => {
	it("reads them from its own file, never Anthropic's", async () => {
		const dir = worktree();
		const file = join(dir, "pi-auth.json");
		writeFileSync(
			file,
			JSON.stringify({
				"openai-codex": { type: "oauth", access: "a", refresh: "r" },
				anthropic: { type: "oauth", access: "b", refresh: "s" },
			}),
		);
		const store = fileCredentials(file);
		expect(await store.read("openai-codex")).toMatchObject({ access: "a" });
		expect(await store.read("anthropic")).toBeUndefined();
		expect(await store.list()).toEqual([
			{ providerId: "openai-codex", type: "oauth" },
		]);
		mkdirSync(join(dir, "none"));
		expect(await fileCredentials(join(dir, "none/x.json")).list()).toEqual([]);
	});
});
