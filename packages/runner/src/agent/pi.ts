import { appendFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
} from "@earendil-works/chord/context";
import type {
	Api,
	AssistantMessage,
	Model,
	Models,
} from "@earendil-works/pi-ai";
import { calculateCost } from "@earendil-works/pi-ai/models";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import {
	createRegistry,
	defineExtension,
	defineTool,
	GenerationTask,
	Harness,
	hook,
	type JsonObject,
	MemoryStorage,
	type ToolExecutionResult,
	type ToolRegistration,
	ToolTask,
} from "@earendil-works/pi-durable";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import {
	type BashPrepare,
	createBashTool,
	createEditTool,
	createReadTool,
	createWriteTool,
} from "@earendil-works/pi-durable/tools";
import { unsafe } from "@earendil-works/pi-schema";
import {
	describeTool,
	modelProvider,
	OUTPUT_TOOL_PREFIX,
	sentenceList,
	type Tool,
} from "@openfabriq/core";
import { z } from "zod";
import { errorText } from "../files.js";
import { fileCredentials } from "../state/pi-logins.js";
import { piAuthPath } from "../state/secrets.js";
import { git } from "../workspace/hardened-git.js";
import {
	type AgentShell,
	agentShell,
} from "../workspace/sandboxed-commands.js";
import { codeSearchTools, SEARCH_TOOLS, searchInput } from "./code-search.js";
import { canonicalPath, fileGuard, outsideReason } from "./guard.js";
import {
	type AgentLauncher,
	type AgentRun,
	budgetReason,
	type EngineTool,
	failedResult,
	timeReason,
} from "./port.js";

// The adapter for models that name a provider: Pi Durable runs the agent in the engine's own process,
// and every guarantee Claude Code keeps for the other adapter is kept here, by the engine's hooks.

/** Pi's file tools, and the names the transcript and the studio know them by: Claude Code's. */
const FILE_TOOLS: Record<string, { kind: "read" | "write"; shown: string }> = {
	read: { kind: "read", shown: "Read" },
	write: { kind: "write", shown: "Write" },
	edit: { kind: "write", shown: "Edit" },
};

/** Pi's own tools by Claude Code's names, and any other tool by its own. */
export const toolName = (name: string) =>
	name === "bash"
		? "Bash"
		: (FILE_TOOLS[name]?.shown ?? SEARCH_TOOLS[name] ?? name);

/** A tool call as the studio names it in a run: Pi's own tools by Claude Code's names, the engine's with its prefix. */
const shownName = (name: string) =>
	toolName(name) === name ? `${OUTPUT_TOOL_PREFIX}${name}` : toolName(name);

/**
 * A tool call's arguments as the studio reads them: Pi's file tools by Claude Code's names, so it shows
 * the file, the change and its line counts. Pi's edit takes its pairs in `edits`, or one beside the path.
 */
export function shownInput(name: string, args: unknown): unknown {
	if (SEARCH_TOOLS[name]) return searchInput(name, args);
	if (!FILE_TOOLS[name] || !args || typeof args !== "object") return args;
	const { path, edits, oldText, newText, ...rest } = args as Record<
		string,
		unknown
	>;
	const shown: Record<string, unknown> = { file_path: path, ...rest };
	if (name !== "edit") return shown;
	const pairs = (
		Array.isArray(edits) ? edits : [{ oldText, newText }]
	) as Record<string, unknown>[];
	const claude = pairs.map((e) => ({
		old_string: e.oldText,
		new_string: e.newText,
	}));
	return claude.length === 1
		? { ...shown, ...claude[0] }
		: { ...shown, edits: claude };
}

/** Why an agent cannot run on Pi, before anything starts: what it would otherwise lose without a word. */
function piRefusal(run: AgentRun): string | undefined {
	const lacks = [
		...(run.plugin ? ["skills"] : []),
		...(run.mcp ? ["the factory's MCP servers"] : []),
		...(run.tools.includes("web") ? ["the web tool"] : []),
	];
	return lacks.length
		? `${run.model} runs through Pi, which cannot offer ${sentenceList(lacks)} yet: give this agent a model without a provider, like sonnet`
		: undefined;
}

/**
 * The file a path names as Pi's file tools open it (pi-durable 1.6.0): odd spaces made plain, a
 * leading @ dropped, ~ and file:// expanded. The guard checks this file, never the words.
 */
export function piPath(cwd: string, path: string): string {
	let p = path.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " ");
	if (p.startsWith("@")) p = p.slice(1);
	if (p === "~") p = homedir();
	else if (p.startsWith("~/")) p = join(homedir(), p.slice(2));
	else if (p.startsWith("file://"))
		try {
			p = fileURLToPath(p);
		} catch {}
	return resolve(cwd, p);
}

/**
 * The file tools' guard: the Claude adapter's boundary, on Pi's tool names. A call it lets through
 * gets the checked file's real path in place of its own, so Pi opens what was checked; a file to
 * read must exist, or Pi would try look-alike names (curly quotes, decomposed accents) unchecked.
 * shortcut: a link the shell swaps in between this check and the tool's own open passes; open the file by a descriptor once Pi takes one.
 */
export function insideWorktree(
	cwd: string,
	readAlso: string[] = [],
): (
	name: string,
	args: unknown,
) => { block: string } | { arguments: JsonObject } | undefined {
	const refused = fileGuard(cwd, readAlso);
	return (name, args) => {
		const tool = FILE_TOOLS[name];
		if (!tool) return undefined;
		const given = (args ?? {}) as JsonObject;
		const path = given.path;
		if (typeof path !== "string") return { block: "a file tool needs a path" };
		const target = piPath(cwd, path);
		if (refused(tool.kind, [target]) !== undefined)
			return { block: outsideReason(path) };
		if (tool.kind === "read" && !existsSync(target))
			return { block: `${path}: no such file` };
		return { arguments: { ...given, path: canonicalPath(target) ?? target } };
	};
}

/** The engine's tools as Pi tools: their arguments checked by their own schema before they run. */
export function piTools(tools: EngineTool[]): ToolRegistration[] {
	return tools.map((t) => {
		const schema = z.object(t.schema);
		// The arguments as the model writes them: one with a default may be left out.
		const { $schema: _, ...json } = z.toJSONSchema(schema, {
			io: "input",
		}) as Record<string, unknown>;
		return defineTool({
			name: t.name,
			description: t.description,
			parameters: unsafe<Record<string, unknown>>(json),
			execute: async (args, _api, context): Promise<ToolExecutionResult> => {
				const parsed = schema.safeParse(args);
				// The run stopped (its time, its budget) does not wait for an engine tool still at work.
				const answer = parsed.success
					? await awaitWithContext(t.run(parsed.data), context)
					: { text: parsed.error.message, isError: true };
				return {
					output: [{ type: "text", text: answer.text }],
					...(answer.isError ? { isError: true } : {}),
				};
			},
		}) as ToolRegistration;
	});
}

/** A launcher on Pi Durable, which reaches providers through `models`: the engine's logins in `piAgent`, a faux model in tests. */
export function piLauncher(deps: { models: () => Models }): AgentLauncher {
	return async (run) => {
		const refused = piRefusal(run);
		const model = modelProvider(run.model);
		if (refused || !model)
			return failedResult(refused ?? `${run.model} names no provider`);
		const transcript = (line: unknown) =>
			appendFileSync(
				run.transcript,
				`${JSON.stringify({ ...(line as object), timestamp: new Date().toISOString() })}\n`,
			);
		let costUsd = 0;
		let turns = 0;
		const tokens = { input: 0, output: 0 };
		let servedModel: string | undefined;
		// The text of the last response: the agent's report, as Claude Code's result holds it.
		let report = "";
		let shell: AgentShell | undefined;
		let pi: OpenPi | undefined;
		let timer: NodeJS.Timeout | undefined;
		const totals = () => ({ costUsd, turns, tokens });
		const models = deps.models();
		const info = models.getModel(model.provider, model.id);
		try {
			if (run.tools.includes("shell"))
				shell = await agentShell(run.cwd, run.network);
			const guard = insideWorktree(run.cwd, shell ? [shell.tmp] : []);
			const coding = codingTools(run.tools, run.cwd, async (execution) => {
				if (!shell)
					throw new Error("the shell is not one of this agent's tools");
				// Nothing of the engine's environment: the agent's own, credential-free.
				execution.inheritEnv = false;
				execution.env = { ...run.env };
				execution.command = await shell.wrap(execution.command);
			});
			const engine = (stop: (why: string) => void) =>
				defineExtension({
					name: "openfabriq",
					tools: piTools(run.outputs.tools),
					hooks: [
						hook(ToolTask, {
							beforeTool: (call) => {
								const checked = guard(call.name, call.arguments);
								if (checked && "block" in checked) return checked;
								run.onStep?.(
									describeTool(
										shownName(call.name),
										shownInput(call.name, call.arguments),
									),
								);
								return checked;
							},
							afterTool: async (call, ran) => {
								run.stop?.afterTool();
								// What the network refused, at the end of the command's output, where the agent reads it.
								const note =
									call.name === "bash" && shell ? await shell.settle() : "";
								const result = note
									? {
											...ran,
											output: [
												...(ran.output ?? []),
												{ type: "text" as const, text: note },
											],
										}
									: ran;
								transcript({
									type: "user",
									message: {
										content: [
											{
												type: "tool_result",
												tool_use_id: call.id,
												// A blocked call has no output: its reason is a diagnostic, which the model also reads.
												content: [
													...(result.output ?? []),
													...(result.diagnostics ?? []).map((d) => ({
														type: "text",
														text: d.message,
													})),
												],
												...(result.isError ? { is_error: true } : {}),
											},
										],
									},
								});
								return note ? result : undefined;
							},
						}),
						hook(GenerationTask, {
							afterResponse: (message) => {
								turns++;
								const served = message.responseModel ?? message.model;
								servedModel = served;
								costUsd += responseCost(message, info);
								tokens.input +=
									message.usage.input +
									message.usage.cacheRead +
									message.usage.cacheWrite;
								tokens.output += message.usage.output;
								transcript(assistantLine(message, served));
								report = responseText(message, "\n").trim();
								if (costUsd > run.budgetUsd) stop(budgetReason(run));
							},
							onYield: async () => {
								const reason = await run.stop?.check();
								return reason === undefined ? undefined : { continue: reason };
							},
						}),
					],
				});
			pi = await openPi({
				models,
				model,
				cwd: run.cwd,
				instructions: run.instructions,
				extensions: (stop) => [coding, engine(stop)],
			});
			const opened = pi;
			timer = setTimeout(() => opened.stop(timeReason(run)), run.timeoutMs);
			transcript({ type: "user", message: { content: run.prompt } });
			const reason = await pi.ask(run.prompt);
			transcript({
				type: "result",
				subtype: reason ? "error" : "success",
				is_error: reason !== undefined,
				num_turns: turns,
				...(reason || report ? { result: reason ?? report } : {}),
			});
			return {
				status: reason ? "failed" : "succeeded",
				...(reason ? { reason } : {}),
				...totals(),
				...(servedModel ? { model: servedModel } : {}),
			};
		} catch (error) {
			return {
				...failedResult(pi?.stopped() ?? errorText(error)),
				...totals(),
			};
		} finally {
			clearTimeout(timer);
			await pi?.close();
			await shell?.close();
		}
	};
}

type Extension = Parameters<ReturnType<typeof createRegistry>["install"]>[0];

/** Pi opened on one conversation, for a run or the chat. */
export interface OpenPi {
	root: Awaited<ReturnType<Harness["root"]>>;
	/** Stops the conversation, once: the first reason stays. */
	stop: (why: string) => void;
	stopped: () => string | undefined;
	/** Sends a message and waits for the answer: undefined once answered, otherwise why not. */
	ask: (content: string) => Promise<string | undefined>;
	close: () => Promise<void>;
}

/**
 * Opens Pi on the conversation `storage` keeps (none by default), with the model, its working folder
 * and instructions, and the tools and hooks of `extensions`, which may stop it.
 */
export async function openPi(setup: {
	models: Models;
	model: { provider: string; id: string };
	cwd: string;
	instructions: string;
	storage?: Parameters<typeof Harness.open>[0];
	extensions: (stop: (why: string) => void) => Extension[];
}): Promise<OpenPi> {
	const context = BACKGROUND_CONTEXT;
	const files = new NodeExecutionEnv({ cwd: setup.cwd });
	let root: OpenPi["root"] | undefined;
	let stopped: string | undefined;
	const stop = (why: string) => {
		if (stopped) return;
		stopped = why;
		root?.abort(context).catch(() => {});
	};
	const registry = createRegistry();
	for (const extension of setup.extensions(stop)) registry.install(extension);
	let harness: Harness | undefined;
	const close = async () => {
		await harness?.close(context).catch(() => {});
		await files.cleanup(context);
	};
	try {
		harness = await Harness.open(
			setup.storage ?? new MemoryStorage(),
			{
				models: setup.models,
				registry,
				env: ({ cwd }) =>
					cwd && cwd !== setup.cwd ? new NodeExecutionEnv({ cwd }) : files,
			},
			context,
		);
		const agent = {
			model: { provider: setup.model.provider, modelId: setup.model.id },
			cwd: setup.cwd,
			instructions: setup.instructions,
		};
		root = await harness.root(context, { agent });
		// A conversation kept from before takes the model and instructions as they are now.
		await root.configure(agent, context);
	} catch (error) {
		await close();
		throw error;
	}
	const opened = root;
	return {
		root: opened,
		stop,
		stopped: () => stopped,
		ask: async (content) => {
			// Stopped before it was asked, such as by a person who already left: nothing is sent.
			if (stopped) return stopped;
			const submission = await opened.submit(
				{ type: "input", content },
				context,
			);
			const settled = await submission.wait(context);
			return stopped ?? settledReason(settled);
		},
		close,
	};
}

/** Every provider Pi knows, with the engine's logins (read at each run) and the keys of its environment. */
export const engineModels = () =>
	builtinModels({ credentials: fileCredentials(piAuthPath()) });

/** The engine's launcher for models that name a provider. */
export const piAgent: AgentLauncher = piLauncher({ models: engineModels });

/** What a response cost: the provider's price, else the catalog's, so a limit never counts it as free. */
export const responseCost = (message: AssistantMessage, info?: Model<Api>) =>
	message.usage.cost.total ||
	(info ? calculateCost(info, message.usage).total : 0);

/** The text of a response, without its thinking or its tool calls. */
export const responseText = (
	message: Pick<AssistantMessage, "content">,
	separator: string,
) =>
	message.content
		.flatMap((block) => (block.type === "text" ? [block.text] : []))
		.join(separator);

/** Why a submission ended without an answer; undefined when it answered. */
const settledReason = (settled: {
	status: string;
	reason?: string | undefined;
	detail?: unknown;
}) =>
	settled.status === "done"
		? undefined
		: [settled.reason, settled.detail].filter(Boolean).join(": ") ||
			"Pi ended without an answer";

/** Pi's tools the agent's `tools` give it; `prepare` runs each shell command in the sandbox. */
function codingTools(tools: Tool[], cwd: string, prepare: BashPrepare) {
	return defineExtension({
		name: "coding",
		tools: [
			...(tools.includes("read")
				? [
						createReadTool(),
						...piTools(codeSearchTools((args) => git(cwd, args))),
					]
				: []),
			...(tools.includes("edit") ? [createWriteTool(), createEditTool()] : []),
			...(tools.includes("shell") ? [createBashTool({ prepare })] : []),
		] as ToolRegistration[],
	});
}

/** A response of the model as the transcript keeps it: an Agent SDK assistant line, which the studio reads. */
function assistantLine(message: AssistantMessage, model: string) {
	return {
		type: "assistant",
		message: {
			model,
			content: message.content.map((block) =>
				block.type === "toolCall"
					? {
							type: "tool_use",
							id: block.id,
							name: shownName(block.name),
							input: shownInput(block.name, block.arguments),
						}
					: block,
			),
		},
	};
}
