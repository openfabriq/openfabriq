import type { SessionUpdate, ToolCallContent } from "@agentclientprotocol/sdk";
import { BRIDGE_SERVER } from "../agent/mcp-bridge/server.js";
import type { ChatEvent } from "./events.js";

// What an ACP agent says during a chat turn, as the chat's events: pure. The turn's end and its
// cost are the runtime's (acp.ts): ACP says them in the answer to session/prompt and usage_update.

/** The chat's tools come through the bridge: a runtime names them its way (OpenCode: openfabriq_list_runs). */
const toolName = (name: string) =>
	name.startsWith(`${BRIDGE_SERVER}_`)
		? name.slice(BRIDGE_SERVER.length + 1)
		: name;

/** A tool call's output as text: its text blocks, else its raw output. */
function resultText(
	content: ToolCallContent[] | null | undefined,
	raw: unknown,
): string {
	const texts = (content ?? []).flatMap((c) =>
		c.type === "content" && c.content.type === "text" ? [c.content.text] : [],
	);
	if (texts.length) return texts.join("\n");
	if (raw === undefined || raw === null) return "";
	return typeof raw === "string" ? raw : JSON.stringify(raw);
}

/** One session update → the chat's events: text, reasoning, a tool's call and its result. */
export function acpChatEvents(update: SessionUpdate): ChatEvent[] {
	switch (update.sessionUpdate) {
		case "agent_message_chunk":
			return update.content.type === "text" && update.content.text
				? [{ type: "text", delta: update.content.text }]
				: [];
		case "agent_thought_chunk":
			return update.content.type === "text" && update.content.text
				? [{ type: "reasoning", delta: update.content.text }]
				: [];
		case "tool_call":
		case "tool_call_update": {
			const events: ChatEvent[] = [];
			if (update.sessionUpdate === "tool_call")
				events.push({
					type: "tool-call",
					id: update.toolCallId,
					name: toolName(update.name ?? update.title),
					args: update.rawInput ?? {},
				});
			if (update.status === "completed" || update.status === "failed")
				events.push({
					type: "tool-result",
					id: update.toolCallId,
					result: resultText(update.content, update.rawOutput),
					...(update.status === "failed" ? { isError: true } : {}),
				});
			return events;
		}
		default:
			return [];
	}
}
