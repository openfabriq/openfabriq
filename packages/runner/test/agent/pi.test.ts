import { execFileSync, spawn } from "node:child_process";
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
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import {
	type FauxResponseStep,
	fauxAssistantMessage,
	fauxProvider,
	fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { canonicalPath } from "../../src/agent/guard.js";
import {
	insideWorktree,
	piLauncher,
	piPath,
	shownInput,
} from "../../src/agent/pi.js";
import {
	type AgentRun,
	engineTool,
	type ToolAnswer,
} from "../../src/agent/port.js";
import type { Proposal } from "../../src/agent/proposals.js";
import {
	fileCredentials,
	PI_AI_VERSION,
	providerAccess,
} from "../../src/state/pi-logins.js";
import { worktreeGit } from "../../src/workspace/hardened-git.js";
import {
	agentShellSandbox,
	endedGroups,
	killGroups,
} from "../../src/workspace/sandboxed-commands.js";

const worktree = () =>
	realpathSync(mkdtempSync(join(tmpdir(), "openfabriq-pi-test-")));

/** A clone whose one commit has `files`, and a run's worktree of it, as the engine makes them. */
function checkout(files: Record<string, string>) {
	const root = worktree();
	const clone = join(root, "repo");
	mkdirSync(clone);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: clone });
	git("init", "-q");
	for (const [path, text] of Object.entries(files))
		writeFileSync(join(clone, path), text);
	git("add", "--all");
	git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
	const dir = join(root, "worktrees", "run-1");
	git("worktree", "add", "-q", "--detach", dir);
	return {
		root,
		dir,
		git: (args: string[]) => worktreeGit(clone, dir, args),
	};
}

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
		git: async () => "",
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
	const block = (result: unknown) =>
		(result as { block?: string } | undefined)?.block;

	it("keeps reads in the worktree and the folders it adds, writes in the worktree, and gives Pi the checked file", () => {
		const cwd = worktree();
		const extra = worktree();
		mkdirSync(join(cwd, "src"));
		writeFileSync(join(cwd, "src/a.ts"), "");
		writeFileSync(join(extra, "shot.png"), "");
		const guard = insideWorktree(cwd, [extra]);
		expect(guard("read", { path: "src/a.ts", offset: 2 })).toEqual({
			arguments: { path: join(cwd, "src/a.ts"), offset: 2 },
		});
		expect(guard("write", { path: "new/file.ts" })).toEqual({
			arguments: { path: join(cwd, "new/file.ts") },
		});
		expect(block(guard("read", { path: join(extra, "shot.png") }))).toBe(
			undefined,
		);
		expect(block(guard("write", { path: join(extra, "shot.png") }))).toMatch(
			/outside the working directory/,
		);
		expect(block(guard("read", { path: "../elsewhere" }))).toMatch(/outside/);
		expect(block(guard("edit", { path: "/etc/hosts" }))).toMatch(/outside/);
		expect(block(guard("write", { path: ".claude/settings.json" }))).toMatch(
			/settings file/,
		);
		expect(block(guard("read", { path: "src/missing.ts" }))).toMatch(
			/no such file/,
		);
		expect(guard("bash", { command: "cat /etc/hosts" })).toBeUndefined();
	});

	it("checks the file Pi would open, not the words: @, ~, file:// and odd spaces", () => {
		const cwd = worktree();
		const outside = worktree();
		writeFileSync(join(outside, "secret.txt"), "");
		const guard = insideWorktree(cwd);
		for (const path of [
			`@${outside}/secret.txt`,
			`file://${outside}/secret.txt`,
			"~/.ssh/id_ed25519",
			"~",
		])
			expect([path, block(guard("read", { path }))]).toEqual([
				path,
				expect.stringMatching(/outside/),
			]);
		expect(
			block(guard("write", { path: `file://${outside}/planted` })),
		).toMatch(/outside/);
		mkdirSync(join(cwd, "a b"));
		writeFileSync(join(cwd, "a b/c.txt"), "");
		expect(guard("read", { path: "@a\u00A0b/c.txt" })).toEqual({
			arguments: { path: join(cwd, "a b/c.txt") },
		});
	});

	it("resolves a path as Pi's own environment does, so an update of Pi that changes it fails here", async () => {
		const cwd = worktree();
		const env = new NodeExecutionEnv({ cwd });
		for (const path of [
			"a/b.txt",
			"../c",
			"/etc/hosts",
			"~",
			"~/x",
			`file://${cwd}/y`,
		]) {
			const opened = await env.absolutePath(path, BACKGROUND_CONTEXT);
			expect([path, piPath(cwd, path)]).toEqual([
				path,
				opened.ok ? opened.value : undefined,
			]);
		}
	});

	it("follows links: one to ~/.ssh set in the worktree is refused", () => {
		const cwd = worktree();
		symlinkSync(join(homedir(), ".ssh"), join(cwd, "keys"));
		const guard = insideWorktree(cwd);
		expect(block(guard("read", { path: "keys/id_ed25519" }))).toMatch(
			/outside/,
		);
		expect(block(guard("write", { path: "keys/authorized_keys" }))).toMatch(
			/outside/,
		);
	});

	it("refuses a link that points nowhere yet: writing through it would create a file outside", () => {
		const cwd = worktree();
		const outside = worktree();
		symlinkSync(join(outside, "not-yet"), join(cwd, "planted"));
		expect(canonicalPath(join(cwd, "planted"))).toBeUndefined();
		expect(block(insideWorktree(cwd)("write", { path: "planted" }))).toMatch(
			/outside/,
		);
		expect(canonicalPath(join(cwd, "a/b/new.ts"))).toBe(
			join(cwd, "a/b/new.ts"),
		);
	});
});

describe("a tool call as the studio reads it", () => {
	it("gives Pi's file tools Claude Code's arguments, so the studio shows the file and the change", () => {
		expect(shownInput("read", { path: "a.ts", offset: 3 })).toEqual({
			file_path: "a.ts",
			offset: 3,
		});
		expect(shownInput("write", { path: "a.ts", content: "x" })).toEqual({
			file_path: "a.ts",
			content: "x",
		});
		expect(
			shownInput("edit", {
				path: "a.ts",
				edits: [{ oldText: "a", newText: "b" }],
			}),
		).toEqual({ file_path: "a.ts", old_string: "a", new_string: "b" });
		expect(
			shownInput("edit", {
				path: "a.ts",
				edits: [
					{ oldText: "a", newText: "b" },
					{ oldText: "c", newText: "d" },
				],
			}),
		).toEqual({
			file_path: "a.ts",
			edits: [
				{ old_string: "a", new_string: "b" },
				{ old_string: "c", new_string: "d" },
			],
		});
		// The older form Pi still takes: one pair beside the path.
		expect(
			shownInput("edit", { path: "a.ts", oldText: "a", newText: "b" }),
		).toEqual({ file_path: "a.ts", old_string: "a", new_string: "b" });
		expect(shownInput("bash", { command: "ls" })).toEqual({ command: "ls" });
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
		expect(transcript[1].message.content[0].input).toEqual({
			file_path: "hello.txt",
			content: "hi",
		});
		// Its last words are the agent's report, which the studio shows on the run's page.
		expect(transcript.at(-1)).toMatchObject({
			type: "result",
			subtype: "success",
			num_turns: 5,
			result: "Fixed.",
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

	it("searches the code with git, which Pi has no tool for, and the studio reads it as Grep and Glob", async () => {
		const { dir: cwd, git } = checkout({ ".gitignore": "build/\n" });
		mkdirSync(join(cwd, "src"));
		writeFileSync(join(cwd, "src", "price.js"), "export const vat = 0.2;\n");
		mkdirSync(join(cwd, "build"));
		writeFileSync(join(cwd, "build", "price.js"), "const vat = 0.2;\n");
		const launch = scripted([
			call("search_code", { pattern: "vat" }),
			call("list_files", { path: "src/**" }),
			call("search_code", { pattern: "nowhere" }),
			fauxAssistantMessage("Found it."),
		]);
		// No shell: the search is all the agent has to find code.
		const { run } = runIn(cwd, { tools: ["read"], git });
		expect(await launch(run)).toMatchObject({ status: "succeeded" });
		const transcript = lines(run.transcript);
		const uses = transcript.flatMap((line) =>
			line.type === "assistant"
				? line.message.content.filter(
						(b: { type: string }) => b.type === "tool_use",
					)
				: [],
		);
		expect(
			uses.map((b: { name: string; input: unknown }) => [b.name, b.input]),
		).toEqual([
			["Grep", { pattern: "vat" }],
			["Glob", { pattern: "src/**" }],
			["Grep", { pattern: "nowhere" }],
		]);
		const results = transcript
			.filter((line) => line.message?.content?.[0]?.type === "tool_result")
			.map((line) => JSON.stringify(line.message.content[0].content));
		// The file the agent made counts; the one .gitignore names does not.
		expect(results[0]).toContain("src/price.js:1:export const vat");
		expect(results[0]).not.toContain("build/");
		expect(results[1]).toContain("src/price.js");
		expect(results[2]).toContain("No match.");
	});

	it("keeps the search in the checkout when the agent pointed its .git elsewhere", async () => {
		const { root, dir, git } = checkout({
			"price.js": "export const vat = 0.2;\n",
		});
		const outside = join(root, "outside");
		mkdirSync(outside);
		writeFileSync(join(outside, "secret.txt"), "vat=hunter2\n");
		// What the agent's edit tool can do: a git dir of its own, whose work tree is anywhere.
		const fake = join(dir, "fake");
		execFileSync("git", ["init", "-q", "--bare", fake]);
		execFileSync("git", [
			"config",
			"--file",
			join(fake, "config"),
			"core.bare",
			"false",
		]);
		execFileSync("git", [
			"config",
			"--file",
			join(fake, "config"),
			"core.worktree",
			outside,
		]);
		writeFileSync(join(dir, ".git"), "gitdir: ./fake\n");
		const launch = scripted([
			call("search_code", { pattern: "vat" }),
			call("list_files", {}),
			fauxAssistantMessage("Done."),
		]);
		const { run } = runIn(dir, { tools: ["read"], git });
		expect(await launch(run)).toMatchObject({ status: "succeeded" });
		const results = lines(run.transcript)
			.filter((line) => line.message?.content?.[0]?.type === "tool_result")
			.map((line) => JSON.stringify(line.message.content[0].content));
		expect(results[0]).toContain("price.js:1:export const vat");
		expect(results.join()).not.toContain("secret");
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

describe("the agent's shell", () => {
	it("writes the .git its worktree shares, for git add and commit, but not the clone's refs, config and hooks", () => {
		const root = worktree();
		const clone = join(root, "clone");
		const git = (cwd: string, ...args: string[]) =>
			execFileSync("git", args, { cwd, stdio: "ignore" });
		mkdirSync(clone);
		git(clone, "init", "-q");
		git(
			clone,
			"-c",
			"user.email=a@b",
			"-c",
			"user.name=a",
			"commit",
			"-q",
			"--allow-empty",
			"-m",
			"init",
		);
		git(clone, "worktree", "add", "-q", join(root, "run"), "-b", "work");
		const { filesystem } = agentShellSandbox(
			join(root, "run"),
			join(root, "tmp"),
			[],
		);
		const common = join(clone, ".git");
		expect(filesystem.allowWrite).toContain(common);
		expect(filesystem.denyWrite).toEqual(
			expect.arrayContaining([join(common, "config"), join(common, "hooks")]),
		);
	});
});

describe("the end of a run", () => {
	it("leaves alone a group that ended before: its id may name another process by then", async () => {
		const dir = worktree();
		const done = spawn("true", { detached: true, stdio: "ignore" });
		await new Promise((exit) => done.on("exit", exit));
		const running = spawn("sleep", ["60"], { detached: true, stdio: "ignore" });
		const file = join(dir, "groups");
		writeFileSync(file, `${done.pid}\n${running.pid}\n`);
		const ended = new Set<number>();
		endedGroups(file, ended);
		expect([...ended]).toEqual([done.pid]);
		const exited = new Promise((exit) => running.on("exit", exit));
		killGroups(file, ended);
		expect(await exited).toBeNull();
	});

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
		// Two runs that refresh at once: the second sees what the first wrote, never the spent login.
		const refreshed: string[] = [];
		await Promise.all(
			["b", "c"].map((access) =>
				store.modify("openai-codex", async (current) => {
					refreshed.push((current as { access: string }).access);
					await new Promise((wait) => setTimeout(wait, 20));
					return { ...(current as object), access } as never;
				}),
			),
		);
		expect(refreshed).toEqual(["a", "b"]);
		mkdirSync(join(dir, "none"));
		expect(await fileCredentials(join(dir, "none/x.json")).list()).toEqual([]);
	});
});

describe("whether the engine reaches a provider", () => {
	it("finds a login in its file, or a key in its environment, and says how to give one", async () => {
		const dir = worktree();
		const file = join(dir, "pi-auth.json");
		// The machine's own key would answer for the test's.
		const machineKey = process.env.GEMINI_API_KEY;
		delete process.env.GEMINI_API_KEY;
		const none = await providerAccess("openai-codex", file);
		expect(none.ready).toBeUndefined();
		expect(none.fix).toBe(
			`log in: cd ${dir} && npx @earendil-works/pi-ai@${PI_AI_VERSION} login openai-codex && mv auth.json pi-auth.json`,
		);
		writeFileSync(
			file,
			JSON.stringify({
				"openai-codex": {
					type: "oauth",
					access: "a",
					refresh: "r",
					expires: Date.now() + 3_600_000,
					accountId: "acct",
				},
			}),
		);
		expect((await providerAccess("openai-codex", file)).ready).toBe("login");
		// A provider reached with a key: its variable, never a value.
		const gemini = await providerAccess("google", file);
		expect(gemini).toEqual({
			fix: "set GEMINI_API_KEY in the engine's environment",
		});
		process.env.GEMINI_API_KEY = "not-a-real-key";
		try {
			expect((await providerAccess("google", file)).ready).toBe("key");
		} finally {
			if (machineKey === undefined) delete process.env.GEMINI_API_KEY;
			else process.env.GEMINI_API_KEY = machineKey;
		}
		// Pi's Claude login is never the engine's: Anthropic takes a key.
		expect((await providerAccess("anthropic", file)).fix).not.toContain(
			"login",
		);
	});

	it("names the login tool of the Pi the engine runs", () => {
		const installed = JSON.parse(
			readFileSync(
				join(
					import.meta.dirname,
					"../../node_modules/@earendil-works/pi-ai/package.json",
				),
				"utf8",
			),
		) as { version: string };
		expect(PI_AI_VERSION).toBe(installed.version);
	});
});
