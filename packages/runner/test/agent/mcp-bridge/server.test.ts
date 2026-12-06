import { mkdtempSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, expect, it } from "vitest";
import { z } from "zod";
import type { AgentMcp } from "../../../src/agent/mcp.js";
import {
	type Bridge,
	startBridge,
} from "../../../src/agent/mcp-bridge/server.js";
import { engineTool } from "../../../src/agent/port.js";

const MCP_SERVER = join(
	import.meta.dirname,
	"../../../../../e2e/support/mcp-server.mjs",
);

const temp = () => mkdtempSync(join(tmpdir(), "of-bridge-"));

const proposed: string[] = [];
const comment = engineTool({
	name: "add_comment",
	description: "Comment on the issue.",
	schema: { body: z.string().min(1) },
	run: async ({ body }) => {
		proposed.push(body);
		return { text: "Recorded." };
	},
});

const local = (tools: string[], command = process.execPath): AgentMcp => ({
	servers: { tracker: { command, args: [MCP_SERVER], env: {} } },
	tools: { tracker: tools },
});

let bridge: Bridge | undefined;
afterEach(async () => {
	await bridge?.close();
	bridge = undefined;
});

/** A client of the bridge, through the stdio relay the runtime would start. */
async function through(b: Bridge, env = b.stdio.env) {
	const client = new Client({ name: "test", version: "1" });
	await client.connect(
		new StdioClientTransport({
			command: b.stdio.command,
			args: b.stdio.args,
			env: { ...env, PATH: process.env.PATH ?? "" },
		}),
	);
	return client;
}

const text = (result: unknown) =>
	(result as { content: { text: string }[] }).content[0]?.text;

it("serves the engine's tools and the listed tools of the factory's servers, and those only", async () => {
	bridge = await startBridge([comment], temp(), local(["echo"]));
	expect(bridge.unavailable).toEqual([]);
	const client = await through(bridge);
	expect((await client.listTools()).tools.map((t) => t.name)).toEqual([
		"add_comment",
		"tracker__echo",
	]);
	expect(
		text(
			await client.callTool({
				name: "add_comment",
				arguments: { body: "Done." },
			}),
		),
	).toBe("Recorded.");
	expect(proposed).toEqual(["Done."]);
	// The engine checks an engine tool's arguments before running it.
	const invalid = await client.callTool({
		name: "add_comment",
		arguments: { body: "" },
	});
	expect(invalid.isError).toBe(true);
	expect(proposed).toEqual(["Done."]);
	expect(
		text(
			await client.callTool({
				name: "tracker__echo",
				arguments: { text: "hi" },
			}),
		),
	).toContain("hi");
	// add exists on the server, but the agent did not list it.
	const unlisted = await client.callTool({
		name: "tracker__add",
		arguments: { a: 1, b: 2 },
	});
	expect(unlisted).toMatchObject({ isError: true });
	expect(text(unlisted)).toBe("No tool tracker__add for this agent.");
	await client.close();
});

it("refuses a connection without the run's token", async () => {
	bridge = await startBridge([comment], temp());
	await expect(
		through(bridge, { OPENFABRIQ_BRIDGE_TOKEN: "guess" }),
	).rejects.toThrow();
	// Straight to the socket, with no token line at all: closed after too many bytes.
	const socket = bridge.stdio.args[2] as string;
	const closed = await new Promise<boolean>((resolve) => {
		const conn = connect(socket, () => conn.write("x".repeat(300)));
		conn.on("close", () => resolve(true));
		conn.on("error", () => resolve(true));
	});
	expect(closed).toBe(true);
});

it("tells which listed servers did not connect and which listed tools do not exist", async () => {
	const dir = mkdtempSync(join(tmpdir(), "openfabriq-bridge-"));
	const broken = join(dir, "broken.sh");
	writeFileSync(broken, "#!/bin/sh\nexit 3\n", { mode: 0o755 });
	bridge = await startBridge([comment], temp(), {
		servers: {
			tracker: { command: process.execPath, args: [MCP_SERVER], env: {} },
			down: { command: broken, args: [], env: {} },
		},
		tools: { tracker: ["echo", "nope"], down: ["x"], ghost: ["y"] },
	});
	expect(bridge.unavailable).toEqual([
		"tracker.nope",
		expect.stringMatching(/^down \(failed: /),
		"ghost (not in the factory)",
	]);
	const client = await through(bridge);
	expect((await client.listTools()).tools.map((t) => t.name)).toEqual([
		"add_comment",
		"tracker__echo",
	]);
	await client.close();
});
