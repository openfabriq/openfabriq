// openfabriq mcp: the chat's tools for an MCP client (Claude Code, OpenCode, Claude Desktop), on
// stdio, and two that write: a manual run, as "openfabriq run" asks for it, and a request opened as
// an issue with the engine's GitHub account. On stdio the machine is the door, as for the CLI.
// It applies nothing and never changes openfabriq/. After "openfabriq login", it relays to the
// team's studio instead, which decides what the person may do.

import { factoryMcpServer, serveStdio } from "@openfabriq/runner";
import { appChatTools, askSubject, cachedStates } from "@openfabriq/studio";
import type { CommandResult } from "../result.js";
import { readStudioLogin } from "../studio-access.js";
import { relayToStudio } from "./mcp-relay.js";
import { gitUserName } from "./run.js";

export async function mcpCommand(): Promise<CommandResult> {
	// stdout carries the protocol only.
	console.log = console.error;
	const login = readStudioLogin();
	if (login) await relayToStudio(login);
	else {
		// What the board and the numbers ask about pull requests, as the studio does: read only.
		const states = cachedStates(askSubject());
		await serveStdio(
			factoryMcpServer(
				(repository) => appChatTools(repository, states),
				undefined,
				{ on: "machine", by: await gitUserName() },
			),
		);
	}
	return { code: 0, output: "" };
}
