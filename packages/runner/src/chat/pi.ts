import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { AssistantMessage, Models } from "@earendil-works/pi-ai";
import { calculateCost } from "@earendil-works/pi-ai/models";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import {
	createRegistry,
	defineExtension,
	GenerationTask,
	Harness,
	hook,
	type ToolRegistration,
	ToolTask,
} from "@earendil-works/pi-durable";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { openNodeJsonlStorage } from "@earendil-works/pi-durable/storage/jsonl/node";
import { createReadTool } from "@earendil-works/pi-durable/tools";
import { type Factory, modelProvider } from "@openfabriq/core";
import { z } from "zod";
import { insideWorktree, piTools, shownInput } from "../agent/pi.js";
import type { EngineTool } from "../agent/port.js";
import { errorText } from "../files.js";
import { fileCredentials } from "../state/pi-logins.js";
import { piAuthPath } from "../state/secrets.js";
import type { ChatTurnInput } from "./chat.js";
import type { ChatEvent } from "./events.js";
import { recordTurn } from "./records.js";
import { type ChatTool, readTool } from "./tools.js";
import { cut } from "./transcript.js";

// The chat on Pi, for a factory whose model names a provider: the same tools and instructions as on
// Claude Code, read-only, each conversation kept in its own folder so the next message resumes it.

export interface PiChatSetup {
	input: ChatTurnInput;
	factory: Factory;
	/** The project's folder: the clone, the applied factory, the runs. */
	dir: string;
	model: string;
	tools: ChatTool[];
	instructions: string;
}

/** A conversation's id names its folder: only an id the engine made opens one. */
const SESSION_ID =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const BUDGET_REASON = "stopped at the cost limit of the factory (usd_per_run)";

/** The engine's logins and keys, as for runs. */
const engineModels = () =>
	builtinModels({ credentials: fileCredentials(piAuthPath()) });

/** The chat's tools as engine tools, so Pi checks their arguments the way it checks the engine's. */
const engineTools = (tools: ChatTool[]): EngineTool[] =>
	tools.map((t) => ({
		name: t.name,
		description: t.description,
		schema: t.inputSchema as z.ZodRawShape,
		run: async (args) => {
			const answer = await t.handler(args as never, {});
			return {
				text: answer.content
					.map((c) => (c.type === "text" ? c.text : `[${c.type}]`))
					.join("\n"),
				...(answer.isError ? { isError: true } : {}),
			};
		},
	}));

/** What Claude Code's Grep and Glob give the chat, which Pi has no tool for: git's, on the clone. */
function codeTools(repo: string): ChatTool[] {
	const git = (...args: string[]) => {
		try {
			return execFileSync("git", ["-C", repo, ...args], {
				encoding: "utf8",
				maxBuffer: 32 * 1024 * 1024,
				stdio: ["ignore", "pipe", "pipe"],
			});
		} catch (error) {
			// git grep says "no match" with status 1 and nothing on stderr.
			const { status, stderr } = error as { status?: number; stderr?: string };
			if (status === 1 && !stderr) return "";
			return `git ${args[0]} failed: ${stderr?.trim() || errorText(error)}`;
		}
	};
	// Git's own glob, which a pathspec cannot use to leave the clone.
	const where = (path?: string) => (path ? ["--", `:(glob)${path}`] : []);
	return [
		readTool(
			"search_code",
			"Lines of the project's code that match a regular expression (extended syntax), with their file and line number. `path` keeps the files that match a glob, like src/**/*.ts.",
			{ pattern: z.string().min(1), path: z.string().optional() },
			({ pattern, path }) =>
				cut(
					git("grep", "-n", "-I", "-E", "-e", pattern, ...where(path)) ||
						"No match.",
					20_000,
				),
		),
		readTool(
			"list_files",
			"The project's files, those git tracks. `path` keeps those that match a glob, like src/**/*.ts.",
			{ path: z.string().optional() },
			({ path }) => cut(git("ls-files", ...where(path)) || "No file.", 20_000),
		),
	];
}

const textOf = (message: Pick<AssistantMessage, "content">) =>
	message.content
		.flatMap((block) => (block.type === "text" ? [block.text] : []))
		.join("");

/** One message of a conversation on Pi, streamed as the chat events the studio already shows. */
export async function* piChatTurn(
	setup: PiChatSetup,
	models: () => Models = engineModels,
): AsyncIterable<ChatEvent> {
	const queue: ChatEvent[] = [];
	let wake = () => {};
	let finished = false;
	const push = (event: ChatEvent) => {
		queue.push(event);
		wake();
	};
	const abort = new AbortController();
	const work = converse(setup, models, push, abort.signal).finally(() => {
		finished = true;
		wake();
	});
	try {
		while (true) {
			while (queue.length > 0) yield queue.shift() as ChatEvent;
			if (finished) break;
			await new Promise<void>((resolve) => {
				wake = resolve;
			});
		}
		await work;
	} finally {
		// The person left the conversation: Pi stops answering.
		abort.abort();
	}
}

async function converse(
	{ input, factory, dir, model, tools, instructions }: PiChatSetup,
	models: () => Models,
	push: (event: ChatEvent) => void,
	left: AbortSignal,
): Promise<void> {
	const named = modelProvider(model);
	if (!named) {
		push({ type: "error", message: `${model} names no provider` });
		return;
	}
	const context = BACKGROUND_CONTEXT;
	const started = Date.now();
	const resumes =
		input.sessionId &&
		SESSION_ID.test(input.sessionId) &&
		existsSync(join(dir, "chats", input.sessionId));
	const sessionId = resumes ? (input.sessionId as string) : randomUUID();
	push({ type: "session", sessionId });
	const repo = join(dir, "repo");
	const files = new NodeExecutionEnv({ cwd: repo });
	const catalog = models();
	const info = catalog.getModel(named.provider, named.id);
	let costUsd = 0;
	let stopped: string | undefined;
	let stop: (why: string) => void = () => {};
	// Text is shown as the provider streams it; a response's own text completes what was shown of it.
	let streaming: number | undefined;
	let shown = "";
	const answered = new Set<number>();
	const calls = new Set<string>();
	const called = (call: { id: string; name: string; arguments: unknown }) => {
		if (calls.has(call.id)) return;
		calls.add(call.id);
		push({
			type: "tool-call",
			id: call.id,
			name: call.name === "read" ? "Read" : call.name,
			args: shownInput(call.name, call.arguments),
		});
	};
	// No write tool and no shell: the file guard only has reads to check.
	const guard = insideWorktree(repo, [join(dir, "factory"), join(dir, "runs")]);
	const chat = defineExtension({
		name: "openfabriq",
		tools: piTools(engineTools([...tools, ...codeTools(repo)])),
		hooks: [
			hook(ToolTask, {
				beforeTool: (call) => {
					called(call);
					return guard(call.name, call.arguments);
				},
				afterTool: (call, ran) => {
					// A call whose arguments Pi refused never reached beforeTool.
					called(call);
					push({
						type: "tool-result",
						id: call.id,
						// A refused call has no output: its reason is a diagnostic.
						result: [
							...(ran.output ?? []).map((o) =>
								o.type === "text" ? o.text : `[${o.type}]`,
							),
							...(ran.diagnostics ?? []).map((d) => d.message),
						].join("\n"),
						...(ran.isError ? { isError: true } : {}),
					});
					return undefined;
				},
			}),
			hook(GenerationTask, {
				afterResponse: (message) => {
					// The provider's price, else the catalog's: the limit never counts a response as free.
					costUsd +=
						message.usage.cost.total ||
						(info ? calculateCost(info, message.usage).total : 0);
					const text = textOf(message);
					const rest =
						streaming !== undefined && text.startsWith(shown)
							? text.slice(shown.length)
							: text;
					if (rest) push({ type: "text", delta: rest });
					if (streaming !== undefined) answered.add(streaming);
					streaming = undefined;
					shown = "";
					if (costUsd > factory.limits.usd_per_run) stop(BUDGET_REASON);
				},
			}),
		],
	});
	const registry = createRegistry();
	registry.install(
		defineExtension({
			name: "reading",
			tools: [createReadTool()] as ToolRegistration[],
		}),
	);
	registry.install(chat);
	let harness: Harness | undefined;
	const leave = () => stop("left");
	left.addEventListener("abort", leave);
	input.signal?.addEventListener("abort", leave);
	try {
		const storage = await openNodeJsonlStorage(
			join(dir, "chats", sessionId),
			context,
		);
		harness = await Harness.open(
			storage,
			{ models: catalog, registry, env: () => files },
			context,
		);
		const agent = {
			model: { provider: named.provider, modelId: named.id },
			cwd: repo,
			instructions,
		};
		const root = await harness.root(context, { agent });
		// A resumed conversation takes the factory's model and instructions as they are now.
		await root.configure(agent, context);
		stop = (why) => {
			if (stopped) return;
			stopped = why;
			root.abort(context).catch(() => {});
		};
		const watch = await root.watch(context);
		watch.start(async (call) => {
			if (call.kind !== "value") return;
			const live = call.value.docs["pi.live"] as
				| { generation?: { message?: AssistantMessage } }
				| undefined;
			const partial = live?.generation?.message;
			if (!partial || answered.has(partial.timestamp)) return;
			if (partial.timestamp !== streaming) {
				streaming = partial.timestamp;
				shown = "";
			}
			const text = textOf(partial);
			if (text.length > shown.length && text.startsWith(shown)) {
				push({ type: "text", delta: text.slice(shown.length) });
				shown = text;
			}
		});
		try {
			const submission = await root.submit(
				{ type: "input", content: input.message },
				context,
			);
			const settled = await submission.wait(context);
			if (stopped === BUDGET_REASON)
				push({ type: "error", message: BUDGET_REASON });
			else if (!stopped && settled.status !== "done")
				push({
					type: "error",
					message:
						[settled.reason, settled.detail].filter(Boolean).join(": ") ||
						"Pi ended without an answer",
				});
		} finally {
			await watch.stop();
		}
	} catch (error) {
		if (!stopped) push({ type: "error", message: errorText(error) });
	} finally {
		left.removeEventListener("abort", leave);
		input.signal?.removeEventListener("abort", leave);
		await harness?.close(context).catch(() => {});
		await files.cleanup(context);
	}
	if (stopped === "left") return;
	const durationMs = Date.now() - started;
	recordTurn(input.repository, {
		at: new Date().toISOString(),
		sessionId,
		costUsd,
		durationMs,
	});
	push({ type: "done", costUsd, durationMs });
}
