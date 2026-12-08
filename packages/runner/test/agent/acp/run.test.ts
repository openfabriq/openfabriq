import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import { acpAgent, MAX_STOP_ROUNDS } from "../../../src/agent/acp/run.js";
import {
	type AgentRun,
	engineTool,
	type Stop,
} from "../../../src/agent/port.js";
import { condenseTranscript } from "../../../src/chat/transcript.js";
import { sandboxReady } from "../../../src/workspace/sandboxed-commands.js";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");

type Step = Record<string, unknown>;
interface Scenario {
	turns: Step[][];
	systemPrompt?: boolean;
	models?: string[];
	deaf?: boolean;
}

/** Runs the fake agent through the ACP launcher; gives the result, what the fake received and the transcript. */
async function play(
	scenario: Scenario,
	more: Partial<AgentRun> = {},
	sandbox = false,
) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "openfabriq-acp-")));
	const log = join(dir, "fake.jsonl");
	const transcript = join(dir, "transcript.jsonl");
	const steps: string[] = [];
	const launch = acpAgent(
		() => ({
			command: process.execPath,
			args: [FAKE],
			cwd: dir,
			env: {
				...(process.env as Record<string, string>),
				FAKE_ACP: JSON.stringify(scenario),
				FAKE_ACP_LOG: log,
			},
		}),
		{ graceMs: 100, sandbox },
	);
	const result = await launch({
		runtime: "opencode",
		prompt: "Do the task.",
		instructions: "You are the implementer.",
		cwd: dir,
		model: "mistral/mistral-large-latest",
		tools: ["read", "edit"],
		network: "any",
		outputs: { tools: [], propose: () => {} },
		budgetUsd: 2,
		timeoutMs: 30_000,
		env: {},
		transcript,
		onStep: (s) => steps.push(s.detail ? `${s.title} ${s.detail}` : s.title),
		...more,
	});
	const lines = (file: string) =>
		existsSync(file)
			? readFileSync(file, "utf8")
					.trim()
					.split("\n")
					.filter(Boolean)
					.map((l) => JSON.parse(l) as Record<string, unknown>)
			: [];
	const received = lines(log);
	return {
		result,
		steps,
		received,
		methods: received.flatMap((r) => (r.method ? [r.method] : [])),
		prompts: received
			.filter((r) => r.method === "session/prompt")
			.map((r) =>
				(r.params as { prompt: { text: string }[] }).prompt.map((b) => b.text),
			),
		transcript: lines(transcript),
	};
}

const usage = (amount: number) => ({
	update: {
		sessionUpdate: "usage_update",
		used: 1000,
		size: 128000,
		cost: { amount, currency: "USD" },
	},
});
const toolCall = (status: string) => ({
	update: {
		sessionUpdate: "tool_call",
		toolCallId: "t1",
		title: "Read",
		kind: "read",
		status,
		rawInput: { file_path: "src/app.ts" },
	},
});
const chunk = (sessionUpdate: string) => (text: string) => ({
	update: { sessionUpdate, content: { type: "text", text } },
});
const say = chunk("agent_message_chunk");
const thought = chunk("agent_thought_chunk");
// OpenCode titles a call by its tool when it starts, then by what it read: the name stays the tool's.
const done = {
	update: {
		sessionUpdate: "tool_call_update",
		toolCallId: "t1",
		title: "app.ts",
		status: "completed",
	},
};

it("runs a turn: the system prompt, the model, each tool call, the cost, and every message in the transcript", async () => {
	let afterTool = 0;
	const stop: Stop = {
		check: async () => undefined,
		afterTool: () => afterTool++,
	};
	const { result, steps, methods, prompts, received, transcript } = await play(
		{
			systemPrompt: true,
			models: ["mistral/mistral-small-latest", "mistral/mistral-large-latest"],
			turns: [
				[
					thought("Where is it? "),
					thought("In src."),
					toolCall("pending"),
					done,
					say("Read "),
					say("it."),
					usage(0.42),
					// Lower than the session's cost so far: forged, a session's cost only grows.
					usage(0.1),
					{
						tokens: { inputTokens: 1200, outputTokens: 80, totalTokens: 1280 },
					},
				],
			],
		},
		{ stop },
	);
	expect(result).toEqual({
		status: "succeeded",
		costUsd: 0.42,
		costBasis: "estimate",
		turns: 1,
		tokens: { input: 1200, output: 80 },
		model: "mistral/mistral-large-latest",
	});
	expect(methods).toEqual([
		"initialize",
		"session/new",
		"session/set_config_option",
		"session/prompt",
	]);
	expect(received[1]?.params).toMatchObject({
		mcpServers: [],
		systemPrompt: {
			mode: "append",
			content: [{ type: "text", text: "You are the implementer." }],
		},
	});
	expect(received[2]?.params).toMatchObject({
		configId: "model",
		value: "mistral/mistral-large-latest",
	});
	expect(prompts).toEqual([["Do the task."]]);
	expect(steps).toEqual(["Read src/app.ts"]);
	expect(afterTool).toBe(1);
	// The lines a Claude Code run writes: what the studio and read_run read, whatever the runtime.
	expect(transcript.map(({ timestamp, uuid, ...line }) => line)).toEqual([
		{
			type: "assistant",
			message: {
				content: [{ type: "thinking", thinking: "Where is it? In src." }],
			},
		},
		{
			type: "assistant",
			message: {
				content: [
					{
						type: "tool_use",
						id: "t1",
						name: "Read",
						input: { file_path: "src/app.ts" },
					},
				],
			},
		},
		{
			type: "user",
			message: {
				content: [{ type: "tool_result", tool_use_id: "t1", content: "" }],
			},
		},
		{
			type: "assistant",
			message: { content: [{ type: "text", text: "Read it." }] },
		},
		{
			type: "result",
			subtype: "success",
			is_error: false,
			errors: [],
			num_turns: 1,
			total_cost_usd: 0.42,
		},
	]);
	expect(
		condenseTranscript(transcript.map((l) => JSON.stringify(l)).join("\n")),
	).toContain("agent: Read it.");
});

it("puts the instructions first in the prompt when the agent takes no system prompt", async () => {
	const { prompts, received } = await play({ turns: [[usage(0.1)]] });
	expect(received[1]?.params).not.toHaveProperty("systemPrompt");
	expect(prompts).toEqual([["You are the implementer.", "Do the task."]]);
});

it("refuses a model the runtime does not offer, before any prompt", async () => {
	const { result, methods } = await play({
		models: ["mistral/mistral-small-latest"],
		turns: [[usage(0.1)]],
	});
	expect(result).toMatchObject({
		status: "failed",
		reason:
			"model mistral/mistral-large-latest is not one the runtime offers: it offers mistral/mistral-small-latest",
		costUsd: 0,
	});
	expect(methods).not.toContain("session/prompt");
});

it("sends the agent back to work with the stop's reason, in the same session, and bounds how often", async () => {
	const reasons = ["The checks fail: fix the test."];
	const stop: Stop = {
		check: async () => reasons.shift(),
		afterTool: () => {},
	};
	const back = await play({ turns: [[usage(0.1)], [usage(0.3)]] }, { stop });
	expect(back.result).toMatchObject({
		status: "succeeded",
		turns: 2,
		costUsd: 0.3,
	});
	expect(back.prompts).toEqual([
		["You are the implementer.", "Do the task."],
		["The checks fail: fix the test."],
	]);

	const always: Stop = {
		check: async () => "Still failing.",
		afterTool: () => {},
	};
	const bounded = await play({ turns: [[usage(0.1)]] }, { stop: always });
	expect(bounded.result).toMatchObject({
		status: "failed",
		reason: `sent back to work ${MAX_STOP_ROUNDS} times at the stop, last because: Still failing.`,
		turns: MAX_STOP_ROUNDS,
	});
});

it("cancels the turn that crosses the budget", async () => {
	const { result, methods } = await play({
		turns: [[usage(2.5), { sleep: 10_000 }]],
	});
	expect(result).toMatchObject({
		status: "failed",
		reason: "stopped at the cost limit of 2 USD (usd_per_run)",
		costUsd: 2.5,
	});
	expect(methods).toContain("session/cancel");
});

it("stops the run at its time: cancel, then the whole process group, its commands too", async () => {
	const { result, methods, received } = await play(
		{
			deaf: true,
			turns: [
				[toolCall("pending"), { command: ["sleep", "30"] }, { sleep: 60_000 }],
			],
		},
		// 1.5 s: time for the session to start under a loaded machine, so the stop cancels it.
		{ timeoutMs: 1500 },
	);
	expect(result).toMatchObject({
		status: "failed",
		reason: "stopped after 0 minutes (minutes_per_run)",
		// It reached the model and never said its cost: the whole budget.
		costUsd: 2,
	});
	expect(methods).toContain("session/cancel");
	const pid = received.find((r) => r.commandPid)?.commandPid as number;
	expect(() => process.kill(pid, 0)).toThrow();
});

it("fails a turn that ends otherwise than by the agent finishing", async () => {
	for (const [stop, reason] of [
		["max_tokens", "the model reached its output limit (max_tokens)"],
		["refusal", "the model refused to go on"],
		[
			"max_turn_requests",
			"the agent reached the runtime's limit of steps (max_turn_requests)",
		],
	])
		expect(
			(await play({ turns: [[usage(0.1), { stop }]] })).result,
		).toMatchObject({ status: "failed", reason, costUsd: 0.1 });
});

it("answers the agent's permission requests by the agent's tools, and a read by the file it names", async () => {
	const { received } = await play({
		turns: [
			[
				// What the agent announced of a call answers for it: OpenCode's request names no file.
				{
					update: {
						sessionUpdate: "tool_call_update",
						toolCallId: "a",
						status: "in_progress",
						rawInput: { filePath: "notes.md" },
					},
				},
				{ permission: { toolCallId: "a", kind: "read", rawInput: {} } },
				{ permission: { toolCallId: "b", kind: "execute" } },
				{ permission: { toolCallId: "c", kind: "other" } },
				// A read of no known file, and one outside the working folder.
				{ permission: { toolCallId: "d", kind: "read" } },
				{
					update: {
						sessionUpdate: "tool_call_update",
						toolCallId: "e",
						status: "in_progress",
						rawInput: { filePath: "/etc/hosts" },
					},
				},
				{ permission: { toolCallId: "e", kind: "read" } },
				usage(0.1),
			],
		],
	});
	expect(
		received.flatMap((r) =>
			r.permission
				? [[r.permission, (r.answer as { outcome: unknown }).outcome]]
				: [],
		),
	).toEqual([
		["read", { outcome: "selected", optionId: "yes" }],
		["execute", { outcome: "selected", optionId: "no" }],
		["other", { outcome: "selected", optionId: "no" }],
		["read", { outcome: "selected", optionId: "no" }],
		["read", { outcome: "selected", optionId: "no" }],
	]);
});

it("fails a run whose agent does not start", async () => {
	const dir = mkdtempSync(join(tmpdir(), "openfabriq-acp-"));
	const result = await acpAgent(
		() => ({
			command: join(dir, "no-such-agent"),
			args: [],
			cwd: dir,
			env: {},
		}),
		{ sandbox: false },
	)({
		runtime: "opencode",
		prompt: "p",
		instructions: "i",
		cwd: dir,
		model: "m/m",
		tools: [],
		network: "any",
		outputs: { tools: [], propose: () => {} },
		budgetUsd: 1,
		timeoutMs: 10_000,
		env: {},
		transcript: join(dir, "t.jsonl"),
	});
	expect(result).toMatchObject({ status: "failed", costUsd: 0, turns: 0 });
	expect(result.reason).toBeTruthy();
});

it("gives the agent the engine's tools and the factory's listed tools through the MCP bridge", async () => {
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
	const server = join(
		import.meta.dirname,
		"../../../../../e2e/support/mcp-server.mjs",
	);
	const { result, received } = await play(
		{
			turns: [
				[
					{
						mcp: {
							name: "add_comment",
							arguments: { body: "Looked into it." },
						},
					},
					{ mcp: { name: "tracker__echo", arguments: { text: "ping" } } },
					usage(0.2),
				],
			],
		},
		{
			outputs: { tools: [comment], propose: () => {} },
			mcp: {
				servers: {
					tracker: { command: process.execPath, args: [server], env: {} },
				},
				tools: { tracker: ["echo", "missing"] },
			},
		},
	);
	expect(proposed).toEqual(["Looked into it."]);
	expect(received.find((r) => r.mcpTools)?.mcpTools).toEqual([
		"add_comment",
		"tracker__echo",
	]);
	expect(
		JSON.stringify(received.find((r) => r.mcp === "tracker__echo")?.result),
	).toContain("ping");
	expect(result).toMatchObject({
		status: "succeeded",
		mcpUnavailable: ["tracker.missing"],
	});
	expect(received[1]?.params).toMatchObject({
		mcpServers: [{ name: "openfabriq" }],
	});
});

const unavailable = await sandboxReady();

it.skipIf(unavailable)(
	"runs the agent's whole process in its sandbox: it writes its worktree and temp folder only, reaches only its sites, and still calls the engine's tools",
	async () => {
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
		const outside = `${mkdtempSync(join(tmpdir(), "openfabriq-outside-"))}/x`;
		const { result, received } = await play(
			{
				turns: [
					[
						{
							shell: [
								`echo note > note.txt && echo "write worktree: ok" || echo "write worktree: refused"`,
								`touch "${outside}" 2>/dev/null && echo "write outside: YES" || echo "write outside: no"`,
								`echo x > "$TMPDIR/x" && echo "TMPDIR: $TMPDIR"`,
								// zsh writes a here-document to a temp file of its own, outside TMPDIR.
								`command -v zsh >/dev/null || echo "zsh heredoc: ok"`,
								`command -v zsh >/dev/null && printf 'cat <<E\\nzsh heredoc: ok\\nE\\n' | zsh 2>&1`,
								`ls ~/.claude >/dev/null 2>&1 && echo "read ~/.claude: YES" || echo "read ~/.claude: no"`,
								`echo "off the list: $(curl -s -o /dev/null -w "%{http_connect}" --max-time 10 https://off-the-list.invalid/)"`,
							].join("\n"),
						},
						{
							mcp: {
								name: "add_comment",
								arguments: { body: "From the sandbox." },
							},
						},
						{ command: ["sleep", "30"], detached: true },
						usage(0.1),
					],
				],
			},
			{ network: [], outputs: { tools: [comment], propose: () => {} } },
			true,
		);
		const shell = String(received.find((r) => r.shell)?.shell);
		expect(result.status, shell).toBe("succeeded");
		expect(shell).toContain("write worktree: ok");
		// Not "write outside: no": on Linux the sandbox hides /tmp's other entries, this folder too,
		// under an empty folder of its own, where the write lands and is gone with the sandbox.
		expect(existsSync(outside)).toBe(false);
		// The run's temp folder, not the sandbox's own.
		expect(shell).toMatch(/TMPDIR: \/.*(openfabriq-agent-|\/of-)/);
		expect(shell).toContain("read ~/.claude: no");
		expect(shell).toContain("zsh heredoc: ok");
		// The sandbox's proxy refuses a site off the network (403), offline or not.
		expect(shell).toContain("off the list: 403");
		expect(proposed).toEqual(["From the sandbox."]);
		// What it left running in its temp folder, out of its process group, is stopped with the run.
		const pid = received.find((r) => r.commandPid)?.commandPid as number;
		expect(() => process.kill(pid, 0)).toThrow();
	},
	30_000,
);

it("gives the runtime a copy of the agent's skills in the run's temp folder: its sandbox hides the project's runs, where the engine builds them", async () => {
	const runDir = realpathSync(mkdtempSync(join(tmpdir(), "openfabriq-run-")));
	mkdirSync(join(runDir, "plugin/skills/notes"), { recursive: true });
	writeFileSync(join(runDir, "plugin/skills/notes/SKILL.md"), "Short.\n");
	let seen: { skills?: string; temp: string; text?: string } | undefined;
	const launch = acpAgent(
		(run, temp) => {
			seen = {
				...(run.skills ? { skills: run.skills } : {}),
				temp,
				text: readFileSync(
					join(run.skills ?? "", "skills/notes/SKILL.md"),
					"utf8",
				),
			};
			return {
				command: process.execPath,
				args: [FAKE],
				cwd: runDir,
				env: {
					...(process.env as Record<string, string>),
					FAKE_ACP: JSON.stringify({ turns: [[]] }),
				},
			};
		},
		{ graceMs: 100, sandbox: false },
	);
	await launch({
		runtime: "opencode",
		prompt: "Do the task.",
		instructions: "You are the implementer.",
		cwd: runDir,
		model: "mistral/mistral-large-latest",
		tools: ["read"],
		network: [],
		outputs: { tools: [], propose: () => {} },
		budgetUsd: 2,
		timeoutMs: 30_000,
		env: {},
		transcript: join(runDir, "transcript.jsonl"),
		skills: join(runDir, "plugin"),
	});
	expect(seen?.skills?.startsWith(seen.temp)).toBe(true);
	expect(seen?.text).toBe("Short.\n");
});
