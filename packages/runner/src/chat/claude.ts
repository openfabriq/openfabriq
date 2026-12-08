import { join } from "node:path";
import {
	type HookCallback,
	type Options,
	query,
	type SDKMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { OUTPUT_TOOL_PREFIX } from "@openfabriq/core";
import { claudeExecutable, claudeTools } from "../agent/claude.js";
import {
	credentialFreeEnv,
	ENGINE_AUTHOR,
	prepareClaudeAuth,
} from "../agent/env.js";
import { insideOnly } from "../agent/guard.js";
import { lockedDownOptions } from "../agent/locked-down.js";
import { repoSettings } from "../agent/repo-settings.js";
import { errorText } from "../files.js";
import type { ChatRuntime, ChatSession } from "./chat.js";
import type { ChatEvent } from "./events.js";

// The chat on Claude Code, by the Agent SDK: read-only, in the project's folders, the clone's
// settings without their hooks.

const READ = ["Read", "Grep", "Glob"];

/** What a chat turn's SDK options are made of, read before the turn starts. */
interface TurnSetup {
	session: ChatSession;
	auth: ReturnType<typeof prepareClaudeAuth>;
	/** The env of the clone's settings, with Claude Code's own variables emptied. */
	repoEnv: Record<string, string>;
	executable: string;
	/** The engine's check of each file tool's path. */
	guard: HookCallback;
}

/** The SDK options of a chat turn. */
function chatOptions({
	session,
	auth,
	repoEnv,
	executable,
	guard,
}: TurnSetup): Options {
	const { dir } = session;
	// The tools as the openfabriq MCP server: mcp__openfabriq__<name>.
	const served = claudeTools(session.tools);
	return lockedDownOptions(
		{
			where: {
				pathToClaudeCodeExecutable: executable,
				cwd: join(dir, "repo"),
				// Reads stay inside these and the clone: Read is not in allowedTools, so dontAsk refuses a path elsewhere.
				additionalDirectories: [join(dir, "factory"), join(dir, "runs")],
				env: auth.env,
			},
			settings: { env: repoEnv },
			session: {
				hooks: { PreToolUse: [{ hooks: [guard] }] },
				systemPrompt: {
					type: "preset",
					preset: "claude_code",
					append: session.instructions,
				},
				model: session.model,
				tools: READ,
				allowedTools: served.names,
				mcpServers: { openfabriq: served.server },
			},
			limits: {
				maxBudgetUsd: session.factory.limits.usd_per_run,
				includePartialMessages: true,
				// Not on a session's first message; arrives after the result.
				promptSuggestions: true,
			},
			control: {
				abortController: session.abort,
				...(session.sessionId ? { resume: session.sessionId } : {}),
			},
		},
		auth,
	);
}

/** The chat on Claude Code; `run` is the SDK's query, a fake one in tests. */
export const claudeChat = (run: typeof query = query): ChatRuntime => ({
	id: "claude-code",
	async *turn(session) {
		let auth: ReturnType<typeof prepareClaudeAuth>;
		try {
			auth = prepareClaudeAuth(credentialFreeEnv(ENGINE_AUTHOR));
		} catch (error) {
			yield {
				type: "error",
				message: `The chat does not start: ${errorText(error)}`,
			};
			return;
		}
		const repoDir = join(session.dir, "repo");
		// The clone's settings, as for agents: their env cannot set Claude Code's own (ANTHROPIC_BASE_URL
		// would send the login or the API key elsewhere), and a credential helper is a command the
		// engine does not run (VULN-005, KEY-001).
		const repo = repoSettings(repoDir, auth.env);
		if (repo.refused) {
			yield {
				type: "error",
				message: `The chat does not start: ${repo.refused}`,
			};
			return;
		}
		const options = chatOptions({
			session,
			auth,
			repoEnv: repo.env,
			executable: claudeExecutable(),
			// The engine's own check, as for agents: a path, once its links are resolved, stays in
			// those folders; a link committed in the clone cannot reach the secrets.
			guard: insideOnly(repoDir, [
				join(session.dir, "factory"),
				join(session.dir, "runs"),
			]),
		});
		for await (const message of run({ prompt: session.message, options }))
			yield* toChatEvents(message, session.costBefore);
	},
});

/**
 * SDK message → chat events. Text and reasoning come from the streamed deltas; the complete
 * assistant message that follows only adds its tool calls. `costBefore` is what the session
 * had cost before this turn: a resumed session's result carries the running total.
 */
export function toChatEvents(message: SDKMessage, costBefore = 0): ChatEvent[] {
	if (message.type === "system" && message.subtype === "init")
		return [{ type: "session", sessionId: message.session_id }];
	if (message.type === "result") {
		const done: ChatEvent = {
			type: "done",
			costUsd: Math.max(0, message.total_cost_usd - costBefore),
			durationMs: message.duration_ms,
		};
		if (message.subtype === "success") return [done];
		const reason =
			message.subtype === "error_max_budget_usd"
				? "stopped at the cost limit of the factory (usd_per_run)"
				: [message.subtype, ...message.errors].join(": ");
		return [{ type: "error", message: reason }, done];
	}
	if (message.type === "prompt_suggestion")
		return message.suggestion.trim()
			? [{ type: "suggestion", text: message.suggestion.trim() }]
			: [];
	if (
		(message.type === "stream_event" ||
			message.type === "assistant" ||
			message.type === "user") &&
		message.parent_tool_use_id
	)
		return [];
	if (message.type === "stream_event") {
		const event = message.event;
		if (event.type !== "content_block_delta") return [];
		// Some models stream their thinking as empty deltas: nothing to show.
		if (event.delta.type === "text_delta" && event.delta.text)
			return [{ type: "text", delta: event.delta.text }];
		if (event.delta.type === "thinking_delta" && event.delta.thinking)
			return [{ type: "reasoning", delta: event.delta.thinking }];
		return [];
	}
	if (message.type === "assistant")
		return message.message.content.flatMap((block) =>
			block.type === "tool_use"
				? [
						{
							type: "tool-call" as const,
							id: block.id,
							name: block.name.replace(OUTPUT_TOOL_PREFIX, ""),
							args: block.input,
						},
					]
				: [],
		);
	if (message.type === "user" && Array.isArray(message.message.content))
		return message.message.content.flatMap((block) =>
			block.type === "tool_result"
				? [
						{
							type: "tool-result" as const,
							id: block.tool_use_id,
							result:
								typeof block.content === "string"
									? block.content
									: (block.content ?? [])
											.map((c) => (c.type === "text" ? c.text : `[${c.type}]`))
											.join("\n"),
							...(block.is_error ? { isError: true } : {}),
						},
					]
				: [],
		);
	return [];
}
