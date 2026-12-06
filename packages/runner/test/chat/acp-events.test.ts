import { expect, it } from "vitest";
import { acpChatEvents } from "../../src/chat/acp-events.js";

it("streams the agent's text and reasoning, and nothing for an empty chunk", () => {
	expect(
		acpChatEvents({
			sessionUpdate: "agent_message_chunk",
			content: { type: "text", text: "Two runs failed." },
		}),
	).toEqual([{ type: "text", delta: "Two runs failed." }]);
	expect(
		acpChatEvents({
			sessionUpdate: "agent_thought_chunk",
			content: { type: "text", text: "Look at the runs." },
		}),
	).toEqual([{ type: "reasoning", delta: "Look at the runs." }]);
	expect(
		acpChatEvents({
			sessionUpdate: "agent_message_chunk",
			content: { type: "text", text: "" },
		}),
	).toEqual([]);
	expect(
		acpChatEvents({ sessionUpdate: "usage_update", used: 10, size: 100 }),
	).toEqual([]);
});

it("names a tool of the chat as the engine does, then gives its result when it ends", () => {
	expect(
		acpChatEvents({
			sessionUpdate: "tool_call",
			toolCallId: "t1",
			title: "openfabriq_list_runs",
			status: "pending",
			rawInput: { status: "failed" },
		}),
	).toEqual([
		{
			type: "tool-call",
			id: "t1",
			name: "list_runs",
			args: { status: "failed" },
		},
	]);
	expect(
		acpChatEvents({
			sessionUpdate: "tool_call_update",
			toolCallId: "t1",
			status: "in_progress",
		}),
	).toEqual([]);
	expect(
		acpChatEvents({
			sessionUpdate: "tool_call_update",
			toolCallId: "t1",
			status: "completed",
			content: [{ type: "content", content: { type: "text", text: "2 runs" } }],
		}),
	).toEqual([{ type: "tool-result", id: "t1", result: "2 runs" }]);
});

it("marks a failed tool's result as an error, with its raw output when it has no text", () => {
	expect(
		acpChatEvents({
			sessionUpdate: "tool_call",
			toolCallId: "t2",
			title: "read",
			status: "failed",
			rawOutput: { error: "outside the project" },
		}),
	).toEqual([
		{ type: "tool-call", id: "t2", name: "read", args: {} },
		{
			type: "tool-result",
			id: "t2",
			result: '{"error":"outside the project"}',
			isError: true,
		},
	]);
});
