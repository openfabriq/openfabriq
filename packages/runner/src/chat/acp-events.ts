import type { SessionUpdate } from "@agentclientprotocol/sdk";
import { resultText, toolEnded, unbridged } from "../agent/acp/events.js";
import type { ChatEvent } from "./events.js";

// What an ACP agent says during a chat turn, as the chat's events: pure. The turn's end and its
// cost are the runtime's (acp.ts): ACP says them in the answer to session/prompt and usage_update.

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
					name:
						unbridged(update.name ?? update.title) ??
						update.name ??
						update.title,
					args: update.rawInput ?? {},
				});
			if (toolEnded(update))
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
