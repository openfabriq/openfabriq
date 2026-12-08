import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Factory, loadFactory } from "@openfabriq/core";
import { expect, it } from "vitest";
import { z } from "zod";
import { engineTool } from "../../src/agent/port.js";
import { acpChat } from "../../src/chat/acp.js";
import type { ChatSession } from "../../src/chat/chat.js";
import type { ChatEvent } from "../../src/chat/events.js";

const FAKE = join(import.meta.dirname, "../agent/acp/fake-agent.mjs");

const factory = loadFactory({
	"factory.yaml":
		"name: F\nrepository: acme/app\nmaintainers: [alice]\nlimits:\n  usd_per_run: 1\n",
}).factory as Factory;

const listRuns = engineTool({
	name: "list_runs",
	description: "The runs.",
	schema: { status: z.string().optional() },
	run: async ({ status }) => ({ text: `2 runs ${status ?? ""}`.trim() }),
});

const usage = (amount: number) => ({
	update: {
		sessionUpdate: "usage_update",
		used: 1000,
		size: 128000,
		cost: { amount, currency: "USD" },
	},
});
const say = (text: string) => ({
	update: {
		sessionUpdate: "agent_message_chunk",
		content: { type: "text", text },
	},
});

/** One chat turn on the fake ACP agent playing `scenario`: its events, and what it received. */
async function turn(
	scenario: object,
	more: Partial<ChatSession> = {},
	abortAfter?: number,
	/** The person leaves at this event, as the studio does when they close the page. */
	leaveAt?: (event: ChatEvent) => boolean,
) {
	const dir = mkdtempSync(join(tmpdir(), "openfabriq-chat-"));
	mkdirSync(join(dir, "repo"));
	const log = join(dir, "fake.jsonl");
	const abort = new AbortController();
	const runtime = acpChat(
		"opencode",
		() => ({
			command: process.execPath,
			args: [FAKE],
			cwd: tmpdir(),
			env: {
				PATH: process.env.PATH ?? "",
				FAKE_ACP: JSON.stringify(scenario),
				FAKE_ACP_LOG: log,
			},
		}),
		{ sandbox: false, graceMs: 200 },
	);
	const events: ChatEvent[] = [];
	if (abortAfter !== undefined) setTimeout(() => abort.abort(), abortAfter);
	for await (const event of runtime.turn({
		repository: "acme/app",
		factory,
		dir,
		message: "Why did run 12 fail?",
		model: "mistral/mistral-large-latest",
		instructions: "You are the chat.",
		tools: [listRuns],
		costBefore: 0,
		abort,
		...more,
	})) {
		events.push(event);
		if (leaveAt?.(event)) break;
	}
	const received = existsSync(log)
		? readFileSync(log, "utf8")
				.trim()
				.split("\n")
				.map((l) => JSON.parse(l) as Record<string, unknown>)
		: [];
	return { events, received, dir };
}

const method = (received: Record<string, unknown>[], name: string) =>
	received.find((r) => r.method === name)?.params as
		| Record<string, unknown>
		| undefined;

it("starts a conversation in the clone: its session, the text, the chat's tools through the bridge, and the turn's cost", async () => {
	const { events, received, dir } = await turn({
		turns: [
			[
				say("Two runs "),
				{
					update: {
						sessionUpdate: "tool_call",
						toolCallId: "t1",
						title: "openfabriq_list_runs",
						status: "pending",
						rawInput: { status: "failed" },
					},
				},
				{ mcp: { name: "list_runs", arguments: { status: "failed" } } },
				say("failed."),
				usage(0.03),
			],
		],
	});
	expect(events.map((e) => e.type)).toEqual([
		"session",
		"text",
		"tool-call",
		"text",
		"done",
	]);
	expect(events[0]).toEqual({ type: "session", sessionId: "s1" });
	expect(events[2]).toMatchObject({ name: "list_runs" });
	expect(events.at(-1)).toMatchObject({ type: "done", costUsd: 0.03 });
	expect(method(received, "session/new")?.cwd).toBe(join(dir, "repo"));
	// The bridge serves the chat's tools, and no other.
	expect(received.find((r) => r.mcpTools)?.mcpTools).toEqual(["list_runs"]);
	// Without a system prompt, the instructions come with the first message.
	expect(
		(
			method(received, "session/prompt")?.prompt as
				| { text: string }[]
				| undefined
		)?.map((b) => b.text),
	).toEqual(["You are the chat.", "Why did run 12 fail?"]);
});

it("resumes a conversation: no new session, the message alone, the cost since the turns before", async () => {
	const { events, received } = await turn(
		{ resume: true, turns: [[say("Yes."), usage(0.5)]] },
		{ sessionId: "s1", costBefore: 0.4 },
	);
	expect(method(received, "session/resume")).toMatchObject({ sessionId: "s1" });
	expect(method(received, "session/new")).toBeUndefined();
	expect(events.map((e) => e.type)).toEqual(["text", "done"]);
	expect((events.at(-1) as { costUsd: number }).costUsd).toBeCloseTo(0.1);
	expect(
		(
			method(received, "session/prompt")?.prompt as
				| { text: string }[]
				| undefined
		)?.map((b) => b.text),
	).toEqual(["Why did run 12 fail?"]);
});

it("loads a conversation when the runtime cannot resume one, without replaying its history", async () => {
	const { events, received } = await turn(
		{ load: true, turns: [[say("Yes.")]] },
		{ sessionId: "s1" },
	);
	expect(method(received, "session/load")).toMatchObject({ sessionId: "s1" });
	expect(events).toEqual([
		{ type: "text", delta: "Yes." },
		// No cost said: the turn counts its whole budget (usd_per_run: 1), as a run does.
		expect.objectContaining({ type: "done", costUsd: 1, costBasis: "budget" }),
	]);
});

it("says so when the runtime cannot continue a conversation", async () => {
	const { events } = await turn({ turns: [[]] }, { sessionId: "s1" });
	expect(events).toEqual([
		{
			type: "error",
			message:
				"opencode cannot continue an earlier conversation: start a new one.",
		},
	]);
});

it("stops the turn that crosses the factory's cost limit", async () => {
	const { events, received } = await turn({
		turns: [[usage(1.5), { sleep: 5000 }]],
	});
	expect(method(received, "session/cancel")).toBeDefined();
	expect(events.slice(-2)).toEqual([
		{
			type: "error",
			message: "stopped at the cost limit of the factory (usd_per_run)",
		},
		expect.objectContaining({ type: "done", costUsd: 1.5 }),
	]);
});

it("ends a turn stopped at the cost limit with the limit and its cost, even when the agent must be killed", async () => {
	const { events } = await turn({
		deaf: true,
		turns: [[usage(1.5), { sleep: 5000 }]],
	});
	expect(events.slice(-2)).toEqual([
		{
			type: "error",
			message: "stopped at the cost limit of the factory (usd_per_run)",
		},
		expect.objectContaining({
			type: "done",
			costUsd: 1.5,
			costBasis: "estimate",
		}),
	]);
});

it("reads only: a write or a command is refused, a read allowed", async () => {
	const { received } = await turn({
		turns: [
			[
				{ permission: { toolCallId: "a", title: "edit", kind: "edit" } },
				{ permission: { toolCallId: "b", title: "bash", kind: "execute" } },
				{
					permission: {
						toolCallId: "c",
						title: "read",
						kind: "read",
						rawInput: { filePath: "README.md" },
					},
				},
			],
		],
	});
	expect(
		received
			.filter((r) => r.permission)
			.map((r) => [
				r.permission,
				(r.answer as { outcome: { optionId?: string } }).outcome.optionId,
			]),
	).toEqual([
		["edit", "no"],
		["execute", "no"],
		["read", "yes"],
	]);
});

it("cancels the turn when the person stops it", async () => {
	const { events, received } = await turn(
		{ turns: [[say("Looking"), { sleep: 5000 }]] },
		{},
		// 1.5 s: time for the session to start under a loaded machine, so the stop cancels it.
		1500,
	);
	expect(method(received, "session/cancel")).toBeDefined();
	expect(events.some((e) => e.type === "error")).toBe(false);
});

it("ends the turn quietly when the person leaves in the middle of an answer", async () => {
	const { events } = await turn(
		{ turns: [[say("Looking"), { sleep: 5000 }]] },
		{},
		undefined,
		(e) => e.type === "text",
	);
	expect(events.at(-1)).toEqual({ type: "text", delta: "Looking" });
	// The prompt still waiting fails when the agent's process ends: no unhandled rejection.
	await new Promise((resolve) => setTimeout(resolve, 500));
});

it("stops a turn after minutes_per_run, whose cost is not measured", async () => {
	// 1.2 s: time for the session to start under a loaded machine, so the stop cancels it.
	const { events, received } = await turn(
		{ turns: [[say("Looking"), { sleep: 5000 }]] },
		{
			factory: {
				...factory,
				limits: { ...factory.limits, minutes_per_run: 0.02 },
			},
		},
	);
	expect(method(received, "session/cancel")).toBeDefined();
	expect(events).toContainEqual({
		type: "error",
		message: "stopped after 0.02 minutes (minutes_per_run)",
	});
});
