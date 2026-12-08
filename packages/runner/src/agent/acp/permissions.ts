import { resolve } from "node:path";
import type {
	RequestPermissionRequest,
	RequestPermissionResponse,
	SessionUpdate,
	ToolCallUpdate,
	ToolKind,
} from "@agentclientprotocol/sdk";
import type { Tool } from "@openfabriq/core";
import { realPath, within } from "../guard.js";

// The engine's answer when an ACP agent asks to use a tool: refused, unless the agent's tools allow
// that kind of call. The runtime's profile and the sandbox around its process stay the guarantee;
// this only never says yes to more.

const KINDS: Record<Tool, ToolKind[]> = {
	read: ["read", "search"],
	edit: ["edit", "delete", "move"],
	shell: ["execute"],
	web: ["fetch"],
	// The engine's run_command tool, served by the engine.
	commands: [],
};

/** The kinds of call that read files: the engine checks the paths they name. */
const READS: ToolKind[] = ["read", "search"];

const filled = (input: unknown) =>
	typeof input === "object" && input !== null && Object.keys(input).length > 0;

/**
 * Whether a call that reads names only files in `readable`, links followed, as Claude Code's file
 * tools are held. Its paths: the locations the agent announced, and its input's filePath and path
 * (OpenCode's names, measured on 1.19.6). A call whose input the engine does not know is refused.
 */
function readsInside(call: ToolCallUpdate, readable: string[]): boolean {
	if (!filled(call.rawInput)) return false;
	const input = call.rawInput as Record<string, unknown>;
	const [cwd = "/"] = readable;
	const roots = readable.map(realPath);
	return [
		...(call.locations ?? []).map((l) => l.path),
		input.filePath,
		input.path,
	]
		.filter((p): p is string => typeof p === "string")
		.every((p) =>
			roots.some((root) => within(realPath(resolve(cwd, p)), root)),
		);
}

/**
 * What an agent announced of each tool call, its input and the files it touches: a permission
 * request may carry none of it (OpenCode's does not), and the engine answers by the paths.
 */
export function announcedCalls() {
	const calls = new Map<string, ToolCallUpdate>();
	return {
		note(update: SessionUpdate) {
			if (
				update.sessionUpdate !== "tool_call" &&
				update.sessionUpdate !== "tool_call_update"
			)
				return;
			const { toolCallId: id } = update;
			if (update.status === "completed" || update.status === "failed") {
				calls.delete(id);
				return;
			}
			const call = calls.get(id) ?? { toolCallId: id };
			if (filled(update.rawInput)) call.rawInput = update.rawInput;
			if (update.locations?.length) call.locations = update.locations;
			calls.set(id, call);
		},
		/** The request, with what was announced of its call where it names nothing. */
		complete(request: RequestPermissionRequest): RequestPermissionRequest {
			const known = calls.get(request.toolCall.toolCallId);
			const { toolCall } = request;
			return {
				...request,
				toolCall: {
					...toolCall,
					rawInput: filled(toolCall.rawInput)
						? toolCall.rawInput
						: known?.rawInput,
					locations: toolCall.locations?.length
						? toolCall.locations
						: (known?.locations ?? null),
				},
			};
		},
	};
}

/**
 * Allow once a call whose kind the agent's tools allow and, when it reads, that reads in `readable`,
 * the working folder first; refuse any other, and a call of no known kind.
 */
export function permissionAnswer(
	request: RequestPermissionRequest,
	tools: Tool[],
	readable: string[],
): RequestPermissionResponse {
	const kind = request.toolCall.kind;
	const allowed =
		kind === "think" ||
		(tools.some((t) => kind && KINDS[t].includes(kind)) &&
			(!kind ||
				!READS.includes(kind) ||
				readsInside(request.toolCall, readable)));
	const option =
		request.options.find(
			(o) => o.kind === (allowed ? "allow_once" : "reject_once"),
		) ?? request.options.find((o) => o.kind === "reject_always");
	// No option to refuse with: cancelled refuses too.
	if (!option) return { outcome: { outcome: "cancelled" } };
	return { outcome: { outcome: "selected", optionId: option.optionId } };
}
