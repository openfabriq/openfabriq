import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
} from "@earendil-works/chord/context";
import type {
	AssistantMessage,
	Credential,
	CredentialStore,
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
import { errorText, writeFileAtomic } from "../files.js";
import { piAuthPath } from "../state/secrets.js";
import {
	type AgentShell,
	agentShell,
} from "../workspace/sandboxed-commands.js";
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

/** A tool call as the studio names it: Pi's own tools by Claude Code's names, the engine's with its prefix. */
const shownName = (name: string) =>
	name === "bash"
		? "Bash"
		: (FILE_TOOLS[name]?.shown ?? `${OUTPUT_TOOL_PREFIX}${name}`);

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
function piTools(tools: EngineTool[]): ToolRegistration[] {
	return tools.map((t) => {
		const schema = z.object(t.schema);
		const { $schema: _, ...json } = z.toJSONSchema(schema) as Record<
			string,
			unknown
		>;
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

// One change of the logins at a time, for every run of the engine: two runs that refreshed the same
// login at once would both spend its refresh token, which the provider replaces at the first use.
let loginChanges: Promise<unknown> = Promise.resolve();

/**
 * The logins of providers that use one, such as a ChatGPT plan, in the engine's own file: Pi reads
 * and refreshes them, the agent's shell never sees the file. Never Anthropic's: Pi's Claude login
 * is billed as extra usage and its requests pass for Claude Code; a key or Claude Code is the way.
 */
export function fileCredentials(file: string): CredentialStore {
	const all = (): Record<string, Credential> => {
		try {
			return JSON.parse(readFileSync(file, "utf8"));
		} catch {
			return {};
		}
	};
	const usable = (providerId: string) => providerId !== "anthropic";
	return {
		read: async (providerId) =>
			usable(providerId) ? all()[providerId] : undefined,
		list: async () =>
			Object.entries(all())
				.filter(([providerId]) => usable(providerId))
				.map(([providerId, credential]) => ({
					providerId,
					type: credential.type,
				})),
		modify: (providerId, change) => {
			const changed = loginChanges.then(async () => {
				if (!usable(providerId)) return undefined;
				const logins = all();
				const next = await change(logins[providerId]);
				if (next)
					writeFileAtomic(
						file,
						`${JSON.stringify({ ...logins, [providerId]: next }, null, 2)}\n`,
						0o600,
					);
				return next ?? logins[providerId];
			});
			loginChanges = changed.catch(() => {});
			return changed;
		},
		delete: async () => {},
	};
}

/** A launcher on Pi Durable, which reaches providers through `models`: the engine's logins in `piAgent`, a faux model in tests. */
export function piLauncher(deps: { models: () => Models }): AgentLauncher {
	return async (run) => {
		const refused = piRefusal(run);
		const model = modelProvider(run.model);
		if (refused || !model)
			return failedResult(refused ?? `${run.model} names no provider`);
		const context = BACKGROUND_CONTEXT;
		const transcript = (line: unknown) =>
			appendFileSync(
				run.transcript,
				`${JSON.stringify({ ...(line as object), timestamp: new Date().toISOString() })}\n`,
			);
		let costUsd = 0;
		let turns = 0;
		const tokens = { input: 0, output: 0 };
		let servedModel: string | undefined;
		let stopped: string | undefined;
		let shell: AgentShell | undefined;
		let harness: Harness | undefined;
		let timer: NodeJS.Timeout | undefined;
		const totals = () => ({ costUsd, turns, tokens });
		const files = new NodeExecutionEnv({ cwd: run.cwd });
		const models = deps.models();
		const info = models.getModel(model.provider, model.id);
		try {
			if (run.tools.includes("shell"))
				shell = await agentShell(run.cwd, run.network);
			const guard = insideWorktree(run.cwd, shell ? [shell.tmp] : []);
			const coding = codingTools(run.tools, async (execution) => {
				if (!shell)
					throw new Error("the shell is not one of this agent's tools");
				// Nothing of the engine's environment: the agent's own, credential-free.
				execution.inheritEnv = false;
				execution.env = { ...run.env };
				execution.command = await shell.wrap(execution.command);
			});
			let stop: (why: string) => void = () => {};
			const engine = defineExtension({
				name: "openfabriq",
				tools: piTools(run.outputs.tools),
				hooks: [
					hook(ToolTask, {
						beforeTool: (call) => {
							const checked = guard(call.name, call.arguments);
							if (checked && "block" in checked) return checked;
							run.onStep?.(describeTool(shownName(call.name), call.arguments));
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
							// The provider's price, else the catalog's: a budget never counts a response as free.
							costUsd +=
								message.usage.cost.total ||
								(info ? calculateCost(info, message.usage).total : 0);
							tokens.input +=
								message.usage.input +
								message.usage.cacheRead +
								message.usage.cacheWrite;
							tokens.output += message.usage.output;
							transcript(assistantLine(message, served));
							if (costUsd > run.budgetUsd) stop(budgetReason(run));
						},
						onYield: async () => {
							const reason = await run.stop?.check();
							return reason === undefined ? undefined : { continue: reason };
						},
					}),
				],
			});
			const registry = createRegistry();
			registry.install(coding);
			registry.install(engine);
			harness = await Harness.open(
				new MemoryStorage(),
				{
					models,
					registry,
					env: ({ cwd }) =>
						cwd && cwd !== run.cwd ? new NodeExecutionEnv({ cwd }) : files,
				},
				context,
			);
			const root = await harness.root(context, {
				agent: {
					model: { provider: model.provider, modelId: model.id },
					cwd: run.cwd,
					instructions: run.instructions,
				},
			});
			stop = (why) => {
				if (stopped) return;
				stopped = why;
				void root.abort(context);
			};
			timer = setTimeout(() => stop(timeReason(run)), run.timeoutMs);
			transcript({ type: "user", message: { content: run.prompt } });
			const submission = await root.submit(
				{ type: "input", content: run.prompt },
				context,
			);
			const settled = await submission.wait(context);
			const reason =
				stopped ??
				(settled.status === "done"
					? undefined
					: [settled.reason, settled.detail].filter(Boolean).join(": ") ||
						"Pi ended without an answer");
			transcript({
				type: "result",
				subtype: reason ? "error" : "success",
				is_error: reason !== undefined,
				num_turns: turns,
				...(reason ? { result: reason } : {}),
			});
			return {
				status: reason ? "failed" : "succeeded",
				...(reason ? { reason } : {}),
				...totals(),
				...(servedModel ? { model: servedModel } : {}),
			};
		} catch (error) {
			return { ...failedResult(stopped ?? errorText(error)), ...totals() };
		} finally {
			clearTimeout(timer);
			await harness?.close(context).catch(() => {});
			await files.cleanup(context);
			await shell?.close();
		}
	};
}

/** The engine's launcher for models that name a provider: every provider Pi knows, with the engine's logins. */
export const piAgent: AgentLauncher = piLauncher({
	models: () => builtinModels({ credentials: fileCredentials(piAuthPath()) }),
});

/** Pi's tools the agent's `tools` give it; `prepare` runs each shell command in the sandbox. */
function codingTools(tools: Tool[], prepare: BashPrepare) {
	return defineExtension({
		name: "coding",
		tools: [
			...(tools.includes("read") ? [createReadTool()] : []),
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
							input: block.arguments,
						}
					: block,
			),
		},
	};
}
