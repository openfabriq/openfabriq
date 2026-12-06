// A fake ACP agent for the tests: it plays the turns of FAKE_ACP (JSON) and notes each request it
// receives, and each permission answer, in FAKE_ACP_LOG.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { Readable, Writable } from "node:stream";
import { agent, ndJsonStream } from "@agentclientprotocol/sdk";

const scenario = JSON.parse(process.env.FAKE_ACP ?? "{}");
const log = (entry) =>
	appendFileSync(
		process.env.FAKE_ACP_LOG ?? "/dev/null",
		`${JSON.stringify(entry)}\n`,
	);
let turn = 0;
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
			agentCapabilities: scenario.systemPrompt
				? { sessionCapabilities: { systemPrompt: {} } }
				: {},
		};
	})
	.onRequest("session/new", ({ params }) => {
		log({ method: "session/new", params });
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
			if (step.command) {
				const child = spawn(step.command[0], step.command.slice(1), {
					stdio: "ignore",
				});
				log({ commandPid: child.pid });
			}
			if (step.sleep) await sleep(step.sleep);
			if (step.stop) return { stopReason: step.stop };
		}
		return { stopReason: cancelled ? "cancelled" : "end_turn" };
	});

app.connect(
	ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)),
);
