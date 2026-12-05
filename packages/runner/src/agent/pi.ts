import {
	appendFileSync,
	lstatSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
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
	type Tool,
} from "@openfabriq/core";
import { z } from "zod";
import { errorText } from "../files.js";
import { piAuthPath } from "../state/secrets.js";
import { agentShell } from "../workspace/sandboxed-commands.js";
import { realPath, within } from "./guard.js";
import type {
	AgentLauncher,
	AgentResult,
	AgentRun,
	EngineTool,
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
export function piRefusal(run: AgentRun): string | undefined {
	const lacks = [
		...(run.plugin ? ["skills"] : []),
		...(run.mcp ? ["the factory's MCP servers"] : []),
		...(run.tools.includes("web") ? ["the web tool"] : []),
	];
	return lacks.length
		? `${run.model} runs through Pi, which cannot offer ${lacks.join(", ")} yet: give this agent a model without a provider, like sonnet`
		: undefined;
}

/**
 * The real path of a file that may not exist yet, links followed; undefined when a link on the way
 * points nowhere: writing through it would create its target, wherever it is.
 */
export function canonicalPath(path: string): string | undefined {
	let existing = resolve(path);
	const rest: string[] = [];
	for (;;) {
		try {
			lstatSync(existing);
			break;
		} catch {
			if (dirname(existing) === existing) return undefined;
			rest.unshift(basename(existing));
			existing = dirname(existing);
		}
	}
	try {
		return join(realpathSync(existing), ...rest);
	} catch {
		return undefined;
	}
}

/**
 * The file tools' guard: `read` stays in the worktree and `readAlso`, `write` and `edit` in the
 * worktree, by real paths, links followed: a link in the worktree to ~/.ssh is refused.
 * shortcut: a link the shell swaps in between this check and the tool's own open passes; open the file by its checked path once Pi takes one.
 */
export function insideWorktree(
	cwd: string,
	readAlso: string[] = [],
): (name: string, args: unknown) => string | undefined {
	const roots = [cwd, ...readAlso].map(realPath);
	return (name, args) => {
		const tool = FILE_TOOLS[name];
		if (!tool) return undefined;
		const path = (args as { path?: unknown } | undefined)?.path;
		if (typeof path !== "string") return "a file tool needs a path";
		const target = canonicalPath(resolve(cwd, path));
		const allowed = tool.kind === "read" ? roots : roots.slice(0, 1);
		return target && allowed.some((root) => within(target, root))
			? undefined
			: `${path} is outside the working directory: ${tool.kind === "read" ? "read" : "change"} only the files of the checkout`;
	};
}

/** The engine's tools as Pi tools: their arguments checked by their own schema before they run. */
export function piTools(tools: EngineTool[]): ToolRegistration[] {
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
		modify: async (providerId, change) => {
			if (!usable(providerId)) return undefined;
			const logins = all();
			const next = await change(logins[providerId]);
			if (next)
				writeFileSync(
					file,
					`${JSON.stringify({ ...logins, [providerId]: next }, null, 2)}\n`,
					{ mode: 0o600 },
				);
			return next ?? logins[providerId];
		},
		delete: async () => {},
	};
}

/**
 * Kills the process groups the run's commands started, read from the file each command's line
 * wrote: what a command left running, `nohup … &` included, ends with the run.
 * shortcut: a process that leaves its group (setsid) escapes it; follow it by its session once a command does.
 */
export function killGroups(file: string): void {
	let text = "";
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return;
	}
	for (const line of new Set(text.split("\n"))) {
		const group = Number(line);
		// Never 0, 1 or a negative id, which name every process of the user, nor the engine's own group.
		if (!Number.isInteger(group) || group <= 1 || group === process.pid)
			continue;
		try {
			process.kill(-group, "SIGKILL");
		} catch {}
	}
}

/** What Pi needs from the engine to reach a provider: its models, with the logins. */
export interface PiDeps {
	models: () => Models;
}

/** A launcher on Pi Durable; `piAgent` is the engine's, tests give their own models. */
export function piLauncher(deps: PiDeps): AgentLauncher {
	return async (run) => {
		const refused = piRefusal(run);
		const model = modelProvider(run.model);
		if (refused || !model)
			return failed(refused ?? `${run.model} names no provider`);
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
		let shell: Awaited<ReturnType<typeof agentShell>> | undefined;
		let harness: Harness | undefined;
		const files = new NodeExecutionEnv({ cwd: run.cwd });
		const models = deps.models();
		const info = models.getModel(model.provider, model.id);
		try {
			if (run.tools.includes("shell"))
				shell = await agentShell(run.cwd, run.network);
			const guard = insideWorktree(run.cwd, shell ? [shell.tmp] : []);
			const coding = codingTools(run.tools, (execution) => {
				if (!shell)
					throw new Error("the shell is not one of this agent's tools");
				// Nothing of the engine's environment: the agent's own, credential-free.
				execution.inheritEnv = false;
				execution.env = { ...run.env };
				execution.command = shell.wrap(execution.command);
			});
			let stop: (why: string) => void = () => {};
			const engine = defineExtension({
				name: "openfabriq",
				tools: piTools(run.outputs.tools),
				hooks: [
					hook(ToolTask, {
						beforeTool: (call) => {
							const block = guard(call.name, call.arguments);
							if (block) return { block };
							run.onStep?.(describeTool(shownName(call.name), call.arguments));
							return undefined;
						},
						afterTool: (call, result) => {
							run.stop?.afterTool();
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
							return undefined;
						},
					}),
					hook(GenerationTask, {
						afterResponse: (message) => {
							turns++;
							servedModel = message.responseModel ?? message.model;
							// The provider's price, else the catalog's: a budget never counts a response as free.
							costUsd +=
								message.usage.cost.total ||
								(info ? calculateCost(info, message.usage).total : 0);
							tokens.input +=
								message.usage.input +
								message.usage.cacheRead +
								message.usage.cacheWrite;
							tokens.output += message.usage.output;
							transcript(assistantLine(message));
							if (costUsd > run.budgetUsd)
								stop(
									`stopped at the cost limit of ${run.budgetUsd} USD (usd_per_run)`,
								);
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
			const timer = setTimeout(
				() =>
					stop(
						`stopped after ${Math.round(run.timeoutMs / 60000)} minutes (minutes_per_run)`,
					),
				run.timeoutMs,
			);
			try {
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
					costUsd,
					turns,
					tokens,
					...(servedModel ? { model: servedModel } : {}),
				};
			} finally {
				clearTimeout(timer);
			}
		} catch (error) {
			return {
				...failed(stopped ?? errorText(error)),
				costUsd,
				turns,
				tokens,
			};
		} finally {
			await harness?.close(context).catch(() => {});
			await files.cleanup(context);
			if (shell) {
				killGroups(shell.groups);
				rmSync(shell.tmp, { recursive: true, force: true });
				rmSync(shell.groups, { force: true });
			}
		}
	};
}

/** The engine's launcher for models that name a provider: every provider Pi knows, with the engine's logins. */
export const piAgent: AgentLauncher = piLauncher({
	models: () => builtinModels({ credentials: fileCredentials(piAuthPath()) }),
});

const failed = (reason: string): AgentResult => ({
	status: "failed",
	reason,
	costUsd: 0,
	turns: 0,
	tokens: { input: 0, output: 0 },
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
function assistantLine(message: AssistantMessage) {
	return {
		type: "assistant",
		message: {
			model: message.responseModel ?? message.model,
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
