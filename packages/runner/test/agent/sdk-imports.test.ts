import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const PACKAGES = join(import.meta.dirname, "../../..");

/** The only files that may import the Agent SDK, and why: the rest of the engine knows no agent engine. */
const ALLOWED: Record<string, string> = {
	"runner/src/agent/claude.ts": "the Claude Code adapter",
	"runner/src/agent/guard.ts": "the file guard, as a Claude Code hook",
	"runner/src/agent/locked-down.ts":
		"the options every Claude Code session gets",
	"runner/src/agent/sandbox.ts": "Claude Code's shell sandbox",
	"runner/src/chat/claude.ts": "the chat on Claude Code",
	"runner/src/chat/mcp.ts":
		"the MCP server for outside clients, built with the SDK's server",
	"runner/src/chat/transcript.ts": "reads the transcripts Claude Code writes",
};

const sources = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory())
			return entry.name === "node_modules" || entry.name === "dist"
				? []
				: sources(path);
		return /\.tsx?$/.test(entry.name) ? [path] : [];
	});

it("keeps the Agent SDK inside the Claude Code adapters", () => {
	const importing = readdirSync(PACKAGES)
		.flatMap((name) => {
			try {
				return sources(join(PACKAGES, name, "src"));
			} catch {
				return [];
			}
		})
		.filter((file) =>
			readFileSync(file, "utf8").includes("@anthropic-ai/claude-agent-sdk"),
		)
		.map((file) => relative(PACKAGES, file))
		.sort();
	expect(importing).toEqual(Object.keys(ALLOWED).sort());
});
