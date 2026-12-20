// openfabriq mcp setup: adds "openfabriq mcp" to the assistants of this machine, Claude Code and
// OpenCode, with their own "mcp add" commands: openfabriq never writes their files, and nothing goes
// in a repository. The command is the same for the factories of this machine and, after
// "openfabriq login", for the team's studio, so it is set up once. One that has it already, by its
// name, through the openfabriq plugin or a claude.ai connector, is left as it is.

import { homedir } from "node:os";
import { errorText, exec, findOnPath } from "@openfabriq/runner";
import type { CommandResult } from "../result.js";

type Run = typeof exec;

interface Assistant {
	name: string;
	command: string;
	has: () => Promise<boolean>;
	add: () => Promise<unknown>;
}

const SERVER = ["openfabriq", "--", "openfabriq", "mcp"];

function assistants(run: Run): Assistant[] {
	// From the home folder: a repository's own settings neither count nor receive the server.
	const at = (timeoutMs: number) => ({ cwd: homedir(), timeoutMs });
	// 60 s: "claude mcp get" waits on the server it starts, the relay to a studio after "login".
	const claude = (args: string[]) => run("claude", args, at(60_000));
	const opencode = (args: string[], timeoutMs = 15_000) =>
		run("opencode", args, at(timeoutMs));
	return [
		{
			name: "Claude Code",
			command: "claude",
			// "mcp get" starts the server to show its status: the slow part when it is already there.
			has: () =>
				Promise.any([
					claude(["mcp", "get", "openfabriq"]),
					claude(["mcp", "get", "plugin:openfabriq:openfabriq"]),
					// A connector added on claude.ai, such as the team's studio by its https address.
					claude(["mcp", "get", "claude.ai openfabriq"]),
				]).then(
					() => true,
					() => false,
				),
			add: () => claude(["mcp", "add", "--scope", "user", ...SERVER]),
		},
		{
			name: "OpenCode",
			command: "opencode",
			has: async () => {
				const { mcp } = JSON.parse(await opencode(["debug", "config"])) as {
					mcp?: { openfabriq?: unknown; servers?: { openfabriq?: unknown } };
				};
				return Boolean(mcp?.openfabriq ?? mcp?.servers?.openfabriq);
			},
			// Versions before --global answer it with their usage, and add to the global settings
			// anyway; another failure is not retried without it, which could add it elsewhere.
			add: () => {
				const add = (...flags: string[]) =>
					opencode(["mcp", "add", ...flags, ...SERVER], 60_000);
				return add("--global").catch((error: unknown) => {
					if (!/^Options:/m.test(errorText(error))) throw error;
					return add();
				});
			},
		},
	];
}

export interface SetupDeps {
	run?: Run;
	/** Asks before adding; without it, adds. */
	confirm?: (question: string) => Promise<boolean>;
	installed?: (command: string) => boolean;
}

/** Adds the server to the assistants of this machine that lack it: one line per assistant. */
export async function setUpAssistants({
	run = exec,
	confirm,
	installed = (command) => findOnPath(command) !== undefined,
}: SetupDeps = {}): Promise<{ lines: string[]; failed: boolean }> {
	const present = assistants(run).filter((a) => installed(a.command));
	if (present.length === 0)
		return {
			lines: [
				'Neither Claude Code nor OpenCode is on this machine: for Claude Desktop, add "openfabriq mcp" as the documentation\'s MCP page shows.',
			],
			failed: false,
		};
	// A check that fails adds nothing: "mcp add" would replace an entry set by hand.
	const has = await Promise.all(
		present.map((a) => a.has().catch((error: unknown) => errorText(error))),
	);
	const lines = present.flatMap((a, i) =>
		has[i] === true
			? [`✓ ${a.name}: already set up`]
			: typeof has[i] === "string"
				? [`✗ ${a.name}: could not check its settings (${has[i]})`]
				: [],
	);
	const unchecked = has.some((h) => typeof h === "string");
	const missing = present.filter((_, i) => has[i] === false);
	if (missing.length === 0) return { lines, failed: unchecked };
	const names = missing.map((a) => a.name).join(" and ");
	if (confirm && !(await confirm(`Add "openfabriq mcp" to ${names}?`))) {
		lines.push(`Not added: "openfabriq mcp setup" adds it to ${names}.`);
		return { lines, failed: unchecked };
	}
	let added = 0;
	for (const assistant of missing)
		try {
			await assistant.add();
			added++;
			lines.push(`✓ ${assistant.name}: added`);
		} catch (error) {
			lines.push(`✗ ${assistant.name}: not added (${errorText(error)})`);
		}
	if (added > 0) lines.push("Restart them if they are open.");
	return { lines, failed: unchecked || added < missing.length };
}

export async function mcpSetupCommand(): Promise<CommandResult> {
	const { lines, failed } = await setUpAssistants();
	return { code: failed ? 1 : 0, output: lines.join("\n") };
}
