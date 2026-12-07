import { randomBytes, timingSafeEqual } from "node:crypto";
import { rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
	CallToolRequestSchema,
	type CallToolResult,
	ListToolsRequestSchema,
	type Tool as McpTool,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { AgentMcp, McpServer } from "../mcp.js";
import type { EngineTool } from "../port.js";
import { BRIDGE_CODE, BRIDGE_TOKEN_VARIABLE } from "./bridge.js";

// The engine's MCP server for an agent in another process: on a Unix socket of its own, behind a
// token. It serves the run's engine tools, and the tools the agent lists of the factory's servers,
// those only: it connects to those servers and relays the calls.

/** The name the runtime gives the bridge's server: its tools are the engine's. */
export const BRIDGE_SERVER = "openfabriq";

/** A listed tool of a factory server, as the bridge names it: <server>__<tool>. */
export const proxiedName = (server: string, tool: string) =>
	`${server}__${tool}`;

export interface Bridge {
	/** The stdio MCP server the runtime starts: it relays to the engine's socket. */
	stdio: { command: string; args: string[]; env: Record<string, string> };
	/** Listed servers that did not connect, and listed tools they do not have: the run goes on without them. */
	unavailable: string[];
	close: () => Promise<void>;
}

const failed = (text: string): CallToolResult => ({
	content: [{ type: "text", text }],
	isError: true,
});

const transportOf = (server: McpServer) =>
	"url" in server
		? new StreamableHTTPClientTransport(new URL(server.url), {
				requestInit: { headers: server.headers ?? {} },
			})
		: new StdioClientTransport({
				command: server.command,
				args: server.args,
				env: server.env,
				stderr: "ignore",
			});

/** One of the factory's servers, connected, with the listed tools it has and those it lacks. */
async function connectServer(
	server: string,
	listed: string[],
	reach: McpServer | undefined,
) {
	const unavailable: string[] = [];
	const proxied: [string, { client: Client; tool: McpTool }][] = [];
	if (!reach)
		return { unavailable: [`${server} (not in the factory)`], proxied };
	const client = new Client({ name: "openfabriq", version: "1" });
	try {
		await client.connect(transportOf(reach));
		const { tools } = await client.listTools();
		for (const name of listed) {
			const tool = tools.find((t) => t.name === name);
			if (tool) proxied.push([proxiedName(server, name), { client, tool }]);
			else unavailable.push(`${server}.${name}`);
		}
		return { client, unavailable, proxied };
	} catch (error) {
		await client.close().catch(() => {});
		return { unavailable: [`${server} (failed: ${String(error)})`], proxied };
	}
}

/** The factory's servers the agent names, connected together, with the listed tools each has. */
async function connectServers(mcp: AgentMcp | undefined) {
	const servers = await Promise.all(
		Object.entries(mcp?.tools ?? {}).map(([server, listed]) =>
			connectServer(server, listed, mcp?.servers[server]),
		),
	);
	return {
		unavailable: servers.flatMap((s) => s.unavailable),
		clients: servers.flatMap((s) => (s.client ? [s.client] : [])),
		proxied: new Map(servers.flatMap((s) => s.proxied)),
	};
}

/** The MCP server one bridge connection talks to. */
function bridgeServer(
	tools: EngineTool[],
	proxied: Map<string, { client: Client; tool: McpTool }>,
): Server {
	const server = new Server(
		{ name: BRIDGE_SERVER, version: "1" },
		{ capabilities: { tools: {} } },
	);
	const listed: McpTool[] = [
		...tools.map((t) => ({
			name: t.name,
			description: t.description,
			inputSchema: z.toJSONSchema(z.object(t.schema)) as McpTool["inputSchema"],
		})),
		...[...proxied].map(([name, { tool }]) => ({ ...tool, name })),
	];
	server.setRequestHandler(ListToolsRequestSchema, async () => ({
		tools: listed,
	}));
	server.setRequestHandler(CallToolRequestSchema, async (request) => {
		const { name } = request.params;
		const args = request.params.arguments ?? {};
		const engine = tools.find((t) => t.name === name);
		if (engine) {
			const parsed = z.object(engine.schema).safeParse(args);
			if (!parsed.success)
				return failed(`Invalid arguments for ${name}: ${parsed.error.message}`);
			const answer = await engine.run(parsed.data);
			return {
				content: [{ type: "text", text: answer.text }],
				...(answer.isError ? { isError: true } : {}),
			};
		}
		const relay = proxied.get(name);
		if (!relay) return failed(`No tool ${name} for this agent.`);
		try {
			return (await relay.client.callTool({
				name: relay.tool.name,
				arguments: args,
			})) as CallToolResult;
		} catch (error) {
			return failed(`${name} failed: ${String(error)}`);
		}
	});
	return server;
}

/**
 * Starts the bridge for a run: the engine's tools, and the factory's tools the agent lists. Its socket
 * is in `dir`, the run's temp folder, where the agent's sandbox lets it connect: a socket's path is
 * limited to about 100 characters, so no folder of its own. The agent may remove it, and so loses its
 * own tools; any connection must still give the token.
 */
export async function startBridge(
	tools: EngineTool[],
	dir: string,
	mcp?: AgentMcp,
): Promise<Bridge> {
	const { unavailable, clients, proxied } = await connectServers(mcp);
	const socket = join(dir, "mcp.sock");
	const token = randomBytes(24).toString("hex");
	const connections = new Set<Socket>();
	const listener = createServer((conn) => {
		connections.add(conn);
		conn.once("close", () => connections.delete(conn));
		let buffered = Buffer.alloc(0);
		const onData = (chunk: Buffer) => {
			buffered = Buffer.concat([buffered, chunk]);
			const nl = buffered.indexOf("\n");
			if (nl < 0) {
				if (buffered.length > 200) conn.destroy();
				return;
			}
			conn.off("data", onData);
			const given = buffered.subarray(0, nl);
			const wanted = Buffer.from(token);
			if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
				conn.destroy();
				return;
			}
			const rest = buffered.subarray(nl + 1);
			void bridgeServer(tools, proxied)
				.connect(new StdioServerTransport(conn, conn))
				.then(() => {
					if (rest.length) conn.unshift(rest);
				});
		};
		conn.on("data", onData);
	});
	await new Promise<void>((resolve, reject) => {
		listener.once("error", reject);
		listener.listen(socket, resolve);
	}).catch(async (error) => {
		// The factory's servers already started: they would outlive the run.
		await Promise.all(clients.map((c) => c.close().catch(() => {})));
		throw error;
	});
	return {
		stdio: {
			command: process.execPath,
			args: ["-e", BRIDGE_CODE, socket],
			env: { [BRIDGE_TOKEN_VARIABLE]: token },
		},
		unavailable,
		close: async () => {
			for (const conn of connections) conn.destroy();
			await new Promise<void>((resolve) => listener.close(() => resolve()));
			await Promise.all(clients.map((c) => c.close().catch(() => {})));
			rmSync(socket, { force: true });
		},
	};
}
