import type { SessionUpdate, ToolCallContent } from "@agentclientprotocol/sdk";
import type { AgentResult } from "../port.js";
import { toolName } from "./events.js";

// A run's transcript on ACP, in the lines a Claude Code run writes: what the studio's run page,
// read_run and learning read, whatever the runtime. Text and thinking, streamed in chunks, become
// one line each; a tool call is written once it ends, with its input and its result.

interface Call {
	name: string;
	input: unknown;
	at: string;
}

function resultText(
	content: ToolCallContent[] | null | undefined,
	raw: unknown,
) {
	const texts = (content ?? []).flatMap((c) =>
		c.type === "content" && c.content.type === "text"
			? [c.content.text]
			: c.type === "diff"
				? [`edited ${c.path}`]
				: [],
	);
	if (texts.length) return texts.join("\n");
	if (raw === undefined || raw === null) return "";
	return typeof raw === "string" ? raw : JSON.stringify(raw);
}

/** Writes the run's lines through `write`, as the agent's updates arrive. */
export function acpTranscript(
	write: (line: object) => void,
	now = () => new Date().toISOString(),
) {
	let open: { kind: "text" | "thinking"; text: string; at: string } | undefined;
	const calls = new Map<string, Call>();
	let count = 0;
	const id = () => `acp-${count++}`;
	const assistant = (at: string, block: object) =>
		write({
			type: "assistant",
			uuid: id(),
			timestamp: at,
			message: { content: [block] },
		});
	const flush = () => {
		if (!open) return;
		assistant(
			open.at,
			open.kind === "text"
				? { type: "text", text: open.text }
				: { type: "thinking", thinking: open.text },
		);
		open = undefined;
	};
	const toolUse = (callId: string, call: Call) =>
		assistant(call.at, {
			type: "tool_use",
			id: callId,
			name: call.name,
			input: call.input && typeof call.input === "object" ? call.input : {},
		});
	return {
		/** What the engine said to the agent after the run's prompt: the stop's reason to go on. */
		prompt(text: string) {
			flush();
			write({
				type: "user",
				uuid: id(),
				timestamp: now(),
				message: { content: text },
			});
		},
		update(update: SessionUpdate) {
			if (
				update.sessionUpdate === "agent_message_chunk" ||
				update.sessionUpdate === "agent_thought_chunk"
			) {
				if (update.content.type !== "text") return;
				const kind =
					update.sessionUpdate === "agent_message_chunk" ? "text" : "thinking";
				if (open?.kind !== kind) {
					flush();
					open = { kind, text: "", at: now() };
				}
				open.text += update.content.text;
				return;
			}
			if (
				update.sessionUpdate !== "tool_call" &&
				update.sessionUpdate !== "tool_call_update"
			)
				return;
			flush();
			const call = calls.get(update.toolCallId) ?? {
				name: "",
				input: undefined,
				at: now(),
			};
			// The first title names the tool; OpenCode's later ones say what it read or ran.
			if (!call.name) call.name = toolName(update) ?? "";
			if (update.rawInput !== undefined) call.input = update.rawInput;
			calls.set(update.toolCallId, call);
			if (update.status !== "completed" && update.status !== "failed") return;
			calls.delete(update.toolCallId);
			toolUse(update.toolCallId, call);
			write({
				type: "user",
				uuid: id(),
				timestamp: now(),
				message: {
					content: [
						{
							type: "tool_result",
							tool_use_id: update.toolCallId,
							content: resultText(update.content, update.rawOutput),
							...(update.status === "failed" ? { is_error: true } : {}),
						},
					],
				},
			});
		},
		/** The run's end: calls that never ended, then its result. */
		end(result: AgentResult) {
			flush();
			for (const [callId, call] of calls) toolUse(callId, call);
			calls.clear();
			const failed = result.status === "failed";
			write({
				type: "result",
				subtype: failed ? "error_during_execution" : "success",
				is_error: failed,
				...(result.reason ? { result: result.reason } : {}),
				errors: result.reason ? [result.reason] : [],
				num_turns: result.turns,
				total_cost_usd: result.costUsd,
			});
		},
	};
}
