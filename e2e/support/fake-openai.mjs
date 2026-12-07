// A fake OpenAI-compatible chat API, written for these tests: OpenCode points at it as a provider's
// base URL. Each request (its Authorization header with the key replaced, its model, the tools
// offered, the system prompt) goes to <log> as a JSON line. FAKE_STEPS, a JSON list of
// { tool, args } or { text }, gives the answers: one step per tool result already in the
// conversation, then "Done.". A request without tools (a title) is answered in text.
//   node fake-openai.mjs <port> <log> [host]
// It prints its port on its first line once it listens (port 0: any free port).
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

const [port = "0", log = "/dev/null", host = "127.0.0.1"] =
	process.argv.slice(2);
const STEPS = JSON.parse(process.env.FAKE_STEPS ?? "[]");
const KEY = process.env.FAKE_KEY ?? "";
let requests = 0;

const server = createServer((req, res) => {
	let raw = "";
	req.on("data", (chunk) => {
		raw += chunk;
	});
	req.on("end", () => {
		if (req.method === "GET" && req.url?.endsWith("/models")) {
			res.writeHead(200, { "content-type": "application/json" }).end(
				JSON.stringify({
					object: "list",
					data: [{ id: "model-a", object: "model" }],
				}),
			);
			return;
		}
		const body = JSON.parse(raw || "{}");
		requests++;
		const messages = body.messages ?? [];
		appendFileSync(
			log,
			`${JSON.stringify({
				n: requests,
				auth: KEY
					? String(req.headers.authorization ?? "").replaceAll(KEY, "<key>")
					: String(req.headers.authorization ?? ""),
				model: body.model,
				tools: (body.tools ?? []).map((t) => t.function.name),
				// What the tools say of themselves: OpenCode's skill tool lists the agent's skills.
				described: (body.tools ?? [])
					.map((t) => t.function.description ?? "")
					.join("\n")
					.slice(0, 20_000),
				system: messages
					.filter((m) => m.role === "system")
					.map((m) => String(m.content).slice(0, 20_000)),
				results: messages
					.filter((m) => m.role === "tool")
					.map((m) => JSON.stringify(m.content).slice(0, 2000)),
				// The person's messages: a resumed conversation carries the earlier ones.
				users: messages
					.filter((m) => m.role === "user")
					.map((m) => JSON.stringify(m.content).slice(0, 2000)),
			})}\n`,
		);
		const done = messages.filter((m) => m.role === "tool").length;
		const step = body.tools?.length
			? (STEPS[done] ?? { text: "Done." })
			: { text: "Title" };
		const delta =
			"text" in step
				? { role: "assistant", content: step.text }
				: {
						role: "assistant",
						tool_calls: [
							{
								index: 0,
								id: `call_${requests}`,
								type: "function",
								function: {
									name: step.tool,
									arguments: JSON.stringify(step.args ?? {}),
								},
							},
						],
					};
		const finish = "text" in step ? "stop" : "tool_calls";
		const usage = {
			prompt_tokens: 1000,
			completion_tokens: 100,
			total_tokens: 1100,
		};
		const id = `c${requests}`;
		if (!body.stream) {
			res.writeHead(200, { "content-type": "application/json" }).end(
				JSON.stringify({
					id,
					object: "chat.completion",
					model: body.model,
					choices: [
						{
							index: 0,
							finish_reason: finish,
							message: {
								role: "assistant",
								content: delta.content ?? null,
								tool_calls: delta.tool_calls,
							},
						},
					],
					usage,
				}),
			);
			return;
		}
		res.writeHead(200, { "content-type": "text/event-stream" });
		const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
		const chunk = (choices, more = {}) =>
			send({
				id,
				object: "chat.completion.chunk",
				model: body.model,
				choices,
				...more,
			});
		chunk([{ index: 0, delta, finish_reason: null }]);
		// The usage on the last chunk with a choice: Mistral's client reads a delta in each one.
		chunk([{ index: 0, delta: {}, finish_reason: finish }], { usage });
		res.end("data: [DONE]\n\n");
	});
});
server.listen(Number(port), host, () => {
	console.log(server.address().port);
});
