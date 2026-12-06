import type {
	RequestPermissionRequest,
	RequestPermissionResponse,
	ToolKind,
} from "@agentclientprotocol/sdk";
import type { Tool } from "@openfabriq/core";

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

/** Allow once a call whose kind the agent's tools allow; refuse any other, and a call of no known kind. */
export function permissionAnswer(
	request: RequestPermissionRequest,
	tools: Tool[],
): RequestPermissionResponse {
	const kind = request.toolCall.kind;
	const allowed =
		kind === "think" || tools.some((t) => kind && KINDS[t].includes(kind));
	const option =
		request.options.find(
			(o) => o.kind === (allowed ? "allow_once" : "reject_once"),
		) ?? request.options.find((o) => o.kind === "reject_always");
	// No option to refuse with: cancelled refuses too.
	if (!option || (!allowed && option.kind.startsWith("allow")))
		return { outcome: { outcome: "cancelled" } };
	return { outcome: { outcome: "selected", optionId: option.optionId } };
}
