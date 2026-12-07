// A fake ACP agent for the tests: it plays the turns of FAKE_ACP (JSON) and notes each request it
// receives, and each permission answer, in FAKE_ACP_LOG.
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { Readable, Writable } from "node:stream";
import { agent, ndJsonStream } from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const scenario = JSON.parse(process.env.FAKE_ACP ?? "{}");
const log = (entry) =>
	appendFileSync(
		process.env.FAKE_ACP_LOG ?? "/dev/null",
		`${JSON.stringify(entry)}\n`,
	);
let turn = 0;
/** The MCP servers session/new gave, and a client of the first, once a step calls a tool. */
let mcpServers = [];
let mcp;
async function mcpClient() {
	if (mcp) return mcp;
	const [server] = mcpServers;
	mcp = new Client({ name: "fake", version: "1" });
	await mcp.connect(
		new StdioClientTransport({
			command: server.command,
			args: server.args,
			env: Object.fromEntries(server.env.map((v) => [v.name, v.value])),
		}),
	);
	log({ mcpTools: (await mcp.listTools()).tools.map((t) => t.name) });
	return mcp;
}
let cancelled = false;
let wake = () => {};
const sleep = (ms) =>
	new Promise((resolve) => {
		const timer = setTimeout(resolve, ms);
		wake = () => {
			clearTimeout(timer);
			resolve();
		};
	});

const app = agent({ name: "fake" })
	.onRequest("initialize", ({ params }) => {
		log({ method: "initialize", params });
		return {
			protocolVersion: 1,
			agentCapabilities: {
				sessionCapabilities: {
					...(scenario.systemPrompt ? { systemPrompt: {} } : {}),
					...(scenario.resume ? { resume: {} } : {}),
				},
				...(scenario.load ? { loadSession: true } : {}),
			},
		};
	})
	.onRequest("session/new", ({ params }) => {
		log({ method: "session/new", params });
		mcpServers = params.mcpServers;
		return {
			sessionId: "s1",
			...(scenario.models
				? {
						configOptions: [
							{
								id: "model",
								name: "Model",
								category: "model",
								type: "select",
								currentValue: scenario.models[0],
								options: scenario.models.map((value) => ({
									value,
									name: value,
								})),
							},
						],
					}
				: {}),
		};
	})
	.onRequest("session/resume", ({ params }) => {
		log({ method: "session/resume", params });
		mcpServers = params.mcpServers;
		return {};
	})
	.onRequest("session/load", async ({ params, client }) => {
		log({ method: "session/load", params });
		mcpServers = params.mcpServers;
		// session/load replays the conversation before it answers.
		await client.notify("session/update", {
			sessionId: params.sessionId,
			update: {
				sessionUpdate: "agent_message_chunk",
				content: { type: "text", text: "An earlier answer." },
			},
		});
		return {};
	})
	.onRequest("session/set_config_option", ({ params }) => {
		log({ method: "session/set_config_option", params });
		return { configOptions: [] };
	})
	.onNotification("session/cancel", ({ params }) => {
		log({ method: "session/cancel", params });
		if (scenario.deaf) return;
		cancelled = true;
		wake();
	})
	.onRequest("session/prompt", async ({ params, client }) => {
		log({ method: "session/prompt", params });
		cancelled = false;
		const steps = scenario.turns[Math.min(turn++, scenario.turns.length - 1)];
		// The turn's tokens, in the usage field of ACP's unstable schema, as OpenCode answers.
		const usage = steps.find((step) => step.tokens)?.tokens;
		const answer = (stopReason) => ({
			stopReason,
			...(usage ? { usage } : {}),
		});
		for (const step of steps) {
			if (cancelled) return { stopReason: "cancelled" };
			if (step.update)
				await client.notify("session/update", {
					sessionId: params.sessionId,
					update: step.update,
				});
			if (step.permission) {
				const answer = await client.request("session/request_permission", {
					sessionId: params.sessionId,
					toolCall: step.permission,
					options: [
						{ optionId: "yes", name: "Allow", kind: "allow_once" },
						{ optionId: "no", name: "Reject", kind: "reject_once" },
					],
				});
				log({ permission: step.permission.kind, answer });
			}
			if (step.mcp) {
				const client = await mcpClient();
				const result = await client.callTool(step.mcp);
				log({ mcp: step.mcp.name, result });
			}
			if (step.command) {
				// detached: out of the agent's process group, as nohup or a daemon gets; in its temp folder.
				const child = spawn(step.command[0], step.command.slice(1), {
					stdio: "ignore",
					...(step.detached ? { detached: true, cwd: process.env.TMPDIR } : {}),
				});
				log({ commandPid: child.pid });
			}
			if (step.shell) {
				let out;
				try {
					out = execFileSync("sh", ["-c", step.shell], { encoding: "utf8" });
				} catch (error) {
					out = `${error.stdout ?? ""}${error.stderr ?? ""}`;
				}
				log({ shell: out });
			}
			if (step.sleep) await sleep(step.sleep);
			if (step.stop) return answer(step.stop);
		}
		return answer(cancelled ? "cancelled" : "end_turn");
	});

app.connect(
	ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)),
);
