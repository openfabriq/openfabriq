import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai/models";
import {
	type FauxResponseStep,
	fauxAssistantMessage,
	fauxProvider,
	fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { beforeEach, expect, it } from "vitest";
import { chatTurn } from "../../src/chat/chat.js";
import type { ChatEvent } from "../../src/chat/events.js";
import { readChats } from "../../src/chat/records.js";
import {
	projectDir,
	readFactoryFolder,
	writeApplied,
} from "../../src/index.js";

// The chat of a factory whose model names a provider, on Pi with pi-ai's faux model: no network, nothing paid.

const REPO = "acme/task-app";
const MODEL = "faux/faux-1";

function faux(
	steps: FauxResponseStep[],
	options: { tokensPerSecond?: number } = {},
) {
	const provider = fauxProvider({
		models: [
			{
				id: "faux-1",
				cost: {
					input: 1,
					output: 5,
					cacheRead: 0.1,
					cacheWrite: 1.25,
				},
			},
		],
		...(options.tokensPerSecond
			? { tokensPerSecond: options.tokensPerSecond }
			: {}),
	});
	provider.setResponses(steps);
	return () => {
		const models = createModels();
		models.setProvider(provider.provider);
		return models;
	};
}

const call = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
	fauxAssistantMessage(fauxToolCall(name, args), { stopReason: "toolUse" });

async function turn(
	message: string,
	models: ReturnType<typeof faux>,
	sessionId?: string,
	signal?: AbortSignal,
) {
	const out: ChatEvent[] = [];
	for await (const e of chatTurn(
		{
			repository: REPO,
			message,
			model: MODEL,
			...(sessionId ? { sessionId } : {}),
			...(signal ? { signal } : {}),
		},
		undefined,
		[],
		models,
	))
		out.push(e);
	return out;
}

beforeEach(() => {
	process.env.OPENFABRIQ_HOME = mkdtempSync(join(tmpdir(), "openfabriq-home-"));
	writeApplied(
		REPO,
		readFactoryFolder(
			join(import.meta.dirname, "../../../../fixtures/valid/sdlc/openfabriq"),
		),
	);
	const repo = join(projectDir(REPO), "repo");
	mkdirSync(join(repo, "src"), { recursive: true });
	writeFileSync(join(repo, "src", "price.js"), "export const vat = 0.2;\n");
	execFileSync("git", ["init", "-q"], { cwd: repo });
	execFileSync("git", ["add", "."], { cwd: repo });
	writeFileSync(join(projectDir(REPO), "secret.txt"), "hunter2\n");
});

it("answers with the chat's tools, read-only in the project's folders, and notes the turn's cost", async () => {
	const events = await turn(
		"Where is the VAT?",
		faux([
			call("search_code", { pattern: "vat", path: "src/**" }),
			call("read", { path: "src/price.js" }),
			call("read", { path: join(projectDir(REPO), "secret.txt") }),
			call("list_runs", {}),
			fauxAssistantMessage("In src/price.js."),
		]),
	);
	const session = events[0];
	expect(session).toMatchObject({ type: "session" });
	const results = events.filter((e) => e.type === "tool-result");
	expect(events.filter((e) => e.type === "tool-call")).toMatchObject([
		{ name: "Grep", args: { pattern: "vat", glob: "src/**" } },
		{ name: "Read", args: { file_path: "src/price.js" } },
		{ name: "Read" },
		{ name: "list_runs" },
	]);
	expect(results[0]).toMatchObject({
		result: "src/price.js:1:export const vat = 0.2;\n",
	});
	expect(String((results[1] as { result: string }).result)).toContain(
		"export const vat",
	);
	// Next to the clone, outside its folders: refused, and nothing of the file shown.
	expect(results[2]).toMatchObject({ isError: true });
	expect(JSON.stringify(results[2])).not.toContain("hunter2");
	expect(results[3]).toMatchObject({ result: "[]" });
	expect(
		events
			.filter((e) => e.type === "text")
			.map((e) => (e as { delta: string }).delta)
			.join(""),
	).toBe("In src/price.js.");
	const done = events.at(-1);
	expect(done).toMatchObject({ type: "done" });
	expect((done as { costUsd: number }).costUsd).toBeGreaterThan(0);
	expect(readChats(REPO)).toMatchObject([
		{ sessionId: (session as { sessionId: string }).sessionId },
	]);
});

it("resumes the conversation the next message names, and only one the engine made", async () => {
	const seen: number[] = [];
	const models = faux([
		fauxAssistantMessage("First."),
		(context) => {
			seen.push(context.messages.length);
			return fauxAssistantMessage("Second.");
		},
		(context) => {
			seen.push(context.messages.length);
			return fauxAssistantMessage("Third.");
		},
	]);
	const first = await turn("One", models);
	const { sessionId } = first[0] as { sessionId: string };
	const second = await turn("Two", models, sessionId);
	expect(second[0]).toEqual({ type: "session", sessionId });
	// A name that is no conversation of the engine's, like a path, starts a new one.
	const third = await turn("Three", models, "../../secrets");
	expect((third[0] as { sessionId: string }).sessionId).not.toBe(sessionId);
	// The resumed conversation holds the first message and its answer; the new one does not.
	expect((seen[0] ?? 0) - (seen[1] ?? 0)).toBe(2);
});

it("streams the text as the provider sends it, each part once", async () => {
	const answer =
		"The factory has four agents, and the reviewer is the busiest one.";
	const events = await turn(
		"Hi",
		// Pi commits the response in progress every 100 ms: slow enough to be seen in parts.
		faux([fauxAssistantMessage(answer)], { tokensPerSecond: 40 }),
	);
	const parts = events
		.filter((e) => e.type === "text")
		.map((e) => (e as { delta: string }).delta);
	expect(parts.length).toBeGreaterThan(1);
	expect(parts.join("")).toBe(answer);
});

it("asks nothing of the provider for a person who left before Pi opened", async () => {
	let asked = false;
	const events = await turn(
		"Hi",
		faux([
			() => {
				asked = true;
				return fauxAssistantMessage("Nobody reads this.");
			},
		]),
		undefined,
		AbortSignal.abort(),
	);
	expect(asked).toBe(false);
	expect(events.map((e) => e.type)).toEqual(["session"]);
	expect(readChats(REPO)).toEqual([]);
});

it("stops at the factory's cost limit and says so", async () => {
	const files = readFactoryFolder(
		join(import.meta.dirname, "../../../../fixtures/valid/sdlc/openfabriq"),
	);
	writeApplied(REPO, {
		...files,
		"factory.yaml": String(files["factory.yaml"]).replace(
			"usd_per_run: 5",
			"usd_per_run: 0.000001",
		),
	});
	const events = await turn(
		"Hi",
		faux([call("list_runs", {}), fauxAssistantMessage("Never.")]),
	);
	expect(events).toContainEqual({
		type: "error",
		message: "stopped at the cost limit of the factory (usd_per_run)",
	});
	expect(events.filter((e) => e.type === "text")).toEqual([]);
	expect(events.at(-1)).toMatchObject({ type: "done" });
});
