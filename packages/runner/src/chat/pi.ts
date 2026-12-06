import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { AssistantMessage, Models } from "@earendil-works/pi-ai";
import {
	defineExtension,
	GenerationTask,
	hook,
	type ToolRegistration,
	ToolTask,
} from "@earendil-works/pi-durable";
import { openNodeJsonlStorage } from "@earendil-works/pi-durable/storage/jsonl/node";
import { createReadTool } from "@earendil-works/pi-durable/tools";
import type { Factory } from "@openfabriq/core";
import { codeSearchTools } from "../agent/code-search.js";
import {
	engineModels,
	insideWorktree,
	type OpenPi,
	openPi,
	piTools,
	responseCost,
	responseText,
	shownInput,
	toolName,
} from "../agent/pi.js";
import type { EngineTool } from "../agent/port.js";
import { errorText } from "../files.js";
import { cloneGit } from "../workspace/hardened-git.js";
import type { ChatTurnInput } from "./chat.js";
import type { ChatEvent } from "./events.js";
import { recordTurn } from "./records.js";

// The chat on Pi, for a factory whose model names a provider: the same tools and instructions as on
// Claude Code, read-only, each conversation kept in its own folder so the next message resumes it.

export interface PiChatSetup {
	input: ChatTurnInput;
	factory: Factory;
	/** The project's folder: the clone, the applied factory, the runs. */
	dir: string;
	model: { provider: string; id: string };
	tools: EngineTool[];
	instructions: string;
}

/** A conversation's id names its folder: only an id the engine made opens one. */
const SESSION_ID =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const BUDGET_REASON = "stopped at the cost limit of the factory (usd_per_run)";

/** Why Pi stopped when the person left the conversation: nothing more is said or recorded. */
const LEFT = "left";

/** One message of a conversation on Pi, streamed as the chat events the studio already shows. */
export async function* piChatTurn(
	setup: PiChatSetup,
	models: () => Models = engineModels,
): AsyncIterable<ChatEvent> {
	const events = new PassThrough({ objectMode: true });
	const left = new AbortController();
	const stop = setup.input.signal
		? AbortSignal.any([left.signal, setup.input.signal])
		: left.signal;
	// Once the person left, the stream is gone: what Pi still says goes nowhere.
	const push = (event: ChatEvent) => {
		if (!events.destroyed) events.write(event);
	};
	void converse(setup, models, push, stop).finally(() => {
		if (!events.destroyed) events.end();
	});
	try {
		yield* events as AsyncIterable<ChatEvent>;
	} finally {
		// The person left the conversation: Pi stops answering.
		left.abort();
	}
}

async function converse(
	{ input, factory, dir, model, tools, instructions }: PiChatSetup,
	models: () => Models,
	push: (event: ChatEvent) => void,
	left: AbortSignal,
): Promise<void> {
	const context = BACKGROUND_CONTEXT;
	const started = Date.now();
	const sessionId =
		input.sessionId &&
		SESSION_ID.test(input.sessionId) &&
		existsSync(join(dir, "chats", input.sessionId))
			? input.sessionId
			: randomUUID();
	push({ type: "session", sessionId });
	const repo = join(dir, "repo");
	const catalog = models();
	const info = catalog.getModel(model.provider, model.id);
	let costUsd = 0;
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
			name: toolName(call.name),
			args: shownInput(call.name, call.arguments),
		});
	};
	// No write tool and no shell: the file guard only has reads to check.
	const guard = insideWorktree(repo, [join(dir, "factory"), join(dir, "runs")]);
	const chat = (stop: (why: string) => void) =>
		defineExtension({
			name: "openfabriq",
			tools: [
				createReadTool(),
				...piTools([
					...tools,
					...codeSearchTools((args) => cloneGit(repo, args)),
				]),
			] as ToolRegistration[],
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
						costUsd += responseCost(message, info);
						const text = responseText(message, "");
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
	let pi: OpenPi | undefined;
	const leave = () => pi?.stop(LEFT);
	left.addEventListener("abort", leave);
	try {
		pi = await openPi({
			models: catalog,
			model,
			cwd: repo,
			instructions,
			storage: await openNodeJsonlStorage(
				join(dir, "chats", sessionId),
				context,
			),
			extensions: (stop) => [chat(stop)],
		});
		// The abort that came while Pi opened found nothing to stop.
		if (left.aborted) pi.stop(LEFT);
		const watch = await pi.root.watch(context);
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
			const text = responseText(partial, "");
			if (text.length > shown.length && text.startsWith(shown)) {
				push({ type: "text", delta: text.slice(shown.length) });
				shown = text;
			}
		});
		try {
			const reason = await pi.ask(input.message);
			// The person who left reads nothing more.
			if (reason && reason !== LEFT) push({ type: "error", message: reason });
		} finally {
			await watch.stop();
		}
	} catch (error) {
		if (!pi?.stopped()) push({ type: "error", message: errorText(error) });
	} finally {
		left.removeEventListener("abort", leave);
		await pi?.close();
	}
	if (pi?.stopped() === LEFT) return;
	const durationMs = Date.now() - started;
	recordTurn(input.repository, {
		at: new Date().toISOString(),
		sessionId,
		costUsd,
		durationMs,
	});
	push({ type: "done", costUsd, durationMs });
}
