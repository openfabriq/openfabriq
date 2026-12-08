import { rm } from "node:fs/promises";
import {
	type ContentBlock,
	type InitializeResponse,
	type McpServer,
	type NewSessionRequest,
	PROTOCOL_VERSION,
	type SessionConfigOption,
} from "@agentclientprotocol/sdk";
import { stopProcessesIn } from "../../workspace/processes.js";
import { BRIDGE_SERVER, type Bridge } from "../mcp-bridge/server.js";
import type { AcpCommand, AcpProcess } from "./client.js";
import { modelOption } from "./events.js";

// What a run and a chat turn on an ACP agent share: how the runtime starts it, the session's
// opening, how it is stopped and what is cleaned up after it.

/** After a cancel, how long the agent has to end its turn before its process is stopped. */
export const GRACE_MS = 5000;
/** How long the agent's process may take to stop once its work is done, before it is killed. */
const CLOSE_MS = 2000;

export const text = (value: string): ContentBlock => ({
	type: "text",
	text: value,
});

/**
 * The prompt, never read as a command: OpenCode runs one, with the shell commands its skill or
 * template holds, when the prompt's text starts with "/", whatever the agent's tools (measured on
 * 1.19.6). The engine's prompts start with its own words; a person's chat message may not.
 */
export function notACommand(prompt: ContentBlock[]): ContentBlock[] {
	const words = prompt
		.map((block) => (block.type === "text" ? block.text : ""))
		.join("");
	return words.trimStart().startsWith("/")
		? [text("A message, not a command:\n\n"), ...prompt]
		: prompt;
}

/** How an ACP runtime starts its agent for a run or a chat turn: its profile builds this. */
export interface AcpStart extends AcpCommand {
	modelHosts?: string[];
	/** Folders besides the working one its file tools read: the engine allows reads there only. */
	readable?: string[];
	/** The runtime gives the agent its instructions itself (its settings): the client sends none. */
	instructionsGiven?: boolean;
	/** false: the runtime does not know the model's price, so its cost is not measured. */
	priced?: boolean;
	/** Once the session has started or resumed: the runtime has read its settings. */
	afterSession?: () => void;
}

type Api = AcpProcess["connection"]["agent"];

/**
 * The agent of one run or turn: `stop` cancels the turn, then stops the process if the agent does
 * not end it; `close` ends the process and what it started in `temp`, and removes `temp`.
 */
export function acpHold(temp: string, graceMs: number) {
	const timers: NodeJS.Timeout[] = [];
	const hold = {
		agent: undefined as AcpProcess | undefined,
		sessionId: undefined as string | undefined,
		bridge: undefined as Bridge | undefined,
		after(ms: number, action: () => void) {
			timers.push(setTimeout(action, ms));
		},
		stop() {
			if (hold.sessionId)
				void hold.agent?.connection.agent
					.notify("session/cancel", { sessionId: hold.sessionId })
					.catch(() => {});
			hold.after(graceMs, () => hold.agent?.kill("SIGTERM"));
			hold.after(2 * graceMs, () => hold.agent?.kill("SIGKILL"));
		},
		async close() {
			for (const t of timers) clearTimeout(t);
			// Let first: the sandbox removes what it made (its sockets in /tmp on Linux) only when it stops.
			hold.agent?.kill("SIGTERM");
			await Promise.race([
				hold.agent?.exited,
				new Promise((resolve) => setTimeout(resolve, CLOSE_MS).unref()),
			]);
			hold.agent?.kill("SIGKILL");
			await hold.agent?.exited;
			await hold.bridge?.close();
			// What the agent started and detached from its process, working in the temp folder: it
			// would outlive the run. The workspace stops those in the worktree when it is released.
			// shortcut: one that changed its working folder elsewhere survives, in its sandbox; the
			// environment would mark it, but macOS shows no other process's environment (measured).
			await stopProcessesIn(temp);
			await rm(temp, { recursive: true, force: true });
		},
	};
	return hold;
}

/**
 * Opens the protocol, then gives what a new, resumed or loaded session takes: the folder, the bridge
 * as the agent's only MCP server, and the instructions as a system prompt when the agent takes one
 * and the runtime gives none. `systemPrompt` false: the agent reads the instructions in the prompt.
 */
export async function openSession(
	api: Api,
	{
		cwd,
		bridge,
		instructions,
		instructionsGiven,
	}: {
		cwd: string;
		bridge: Bridge | undefined;
		instructions: string;
		instructionsGiven: boolean;
	},
) {
	const init: InitializeResponse = await api.request("initialize", {
		protocolVersion: PROTOCOL_VERSION,
		// The engine reads and writes no file and runs no command for the agent.
		clientCapabilities: {
			fs: { readTextFile: false, writeTextFile: false },
			terminal: false,
		},
		clientInfo: { name: "openfabriq", version: "1" },
	});
	const caps = init.agentCapabilities;
	const systemPrompt =
		!instructionsGiven && !!caps?.sessionCapabilities?.systemPrompt;
	const mcpServers: McpServer[] = bridge
		? [
				{
					name: BRIDGE_SERVER,
					command: bridge.stdio.command,
					args: bridge.stdio.args,
					env: Object.entries(bridge.stdio.env).map(([name, value]) => ({
						name,
						value,
					})),
				},
			]
		: [];
	const params: NewSessionRequest = {
		cwd,
		mcpServers,
		...(systemPrompt
			? {
					systemPrompt: {
						mode: "append",
						content: [text(instructions)],
					},
				}
			: {}),
	};
	return { caps, systemPrompt, params };
}

/** Sets the session's model when the agent offers a choice: what it refuses, if it does. */
export async function chooseModel(
	api: Api,
	sessionId: string,
	options: SessionConfigOption[] | null | undefined,
	model: string,
): Promise<string | undefined> {
	const option = modelOption(options, model);
	if (option && "refused" in option) return option.refused;
	if (option)
		await api.request("session/set_config_option", {
			sessionId,
			configId: option.configId,
			value: model,
		});
}
