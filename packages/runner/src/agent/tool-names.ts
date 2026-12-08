import type { Runtime, Tool } from "@openfabriq/core";

// The runtime's own tools that each of an agent's tools opens: what the adapters allow, and what
// the studio shows. The engine's run_command comes through its server on both runtimes.

/** Claude Code's tools. */
export const CLAUDE_CODE_TOOLS: Record<Tool, string[]> = {
	read: ["Read", "Grep", "Glob"],
	edit: ["Edit", "Write"],
	shell: ["Bash"],
	web: ["WebFetch", "WebSearch"],
	commands: [],
};

/** OpenCode's permissions; websearch is added when the agent's web reaches any site. */
export const OPENCODE_TOOLS: Record<Tool, string[]> = {
	read: ["read", "glob", "grep", "list"],
	edit: ["edit"],
	shell: ["bash"],
	web: ["webfetch"],
	commands: [],
};

/** For each of the agent's tools, the runtime's tools it opens, as a person reads them. */
export function runtimeTools(
	runtime: Runtime,
	tools: Tool[],
): Partial<Record<Tool, string[]>> {
	const names = runtime === "claude-code" ? CLAUDE_CODE_TOOLS : OPENCODE_TOOLS;
	return Object.fromEntries(
		tools.map((t) => [t, t === "commands" ? ["run_command"] : names[t]]),
	);
}
