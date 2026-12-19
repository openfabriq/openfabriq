import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import { type Factory, loadFactory } from "@openfabriq/core";
import { beforeEach, expect, it } from "vitest";
import { z } from "zod";
import {
	answerMessage,
	factoryMcpServer,
	type McpCaller,
	serveStdio,
} from "../../src/chat/mcp.js";
import { chatTools, readTool } from "../../src/chat/tools.js";
import {
	readFactoryFolder,
	takeRequests,
	writeApplied,
} from "../../src/index.js";
import { appendRun, type RunRecord } from "../../src/state/journal.js";

const REPO = "acme/task-app";
const FIXTURE = join(
	import.meta.dirname,
	"../../../../fixtures/valid/sdlc/openfabriq",
);

const run: RunRecord = {
	id: "r1",
	repository: REPO,
	automation: "implement-ready-issues",
	agent: "implementer",
	event: "issue.labeled",
	isPullRequest: false,
	status: "failed",
	queuedAt: "2026-11-02T00:00:00Z",
	outputs: [],
};

beforeEach(() => {
	process.env.OPENFABRIQ_HOME = mkdtempSync(join(tmpdir(), "openfabriq-home-"));
	writeApplied(REPO, readFactoryFolder(FIXTURE));
	appendRun(run);
});

/** The fields of the server's answers that these tests read. */
interface Answer {
	result: {
		serverInfo: { name: string };
		instructions: string;
		tools: {
			name: string;
			annotations: { readOnlyHint: boolean };
			inputSchema: { properties: { project: { type: string } } };
		}[];
		content: { text: string }[];
		isError?: boolean;
	};
}

/** A client on the other end of the stdio: sends a request, waits for its answer. */
function client(...appTools: Parameters<typeof factoryMcpServer>) {
	const input = new PassThrough();
	const output = new PassThrough();
	const served = serveStdio(factoryMcpServer(...appTools), input, output);
	const answers = new Map<number, (m: Answer) => void>();
	(async () => {
		for await (const line of createInterface({ input: output })) {
			const message = JSON.parse(line) as Answer & { id: number };
			answers.get(message.id)?.(message);
		}
	})();
	let id = 0;
	const ask = (method: string, params: object = {}) => {
		id += 1;
		const answer = new Promise<Answer>((resolve) => answers.set(id, resolve));
		input.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
		return answer;
	};
	const call = async (name: string, args: object = {}) =>
		(await ask("tools/call", { name, arguments: args })).result;
	const close = () => {
		input.end();
		return served;
	};
	return { ask, call, close };
}

it("lists the chat's read-only tools with the project, and says the content is data", async () => {
	const { ask, close } = client(() => [
		readTool("metrics", "The numbers.", {}, () => ({ runs: 1 })),
	]);
	const init = await ask("initialize", {
		protocolVersion: "2025-06-18",
		capabilities: {},
		clientInfo: { name: "test", version: "1" },
	});
	expect(init.result.serverInfo.name).toBe("openfabriq");
	expect(init.result.instructions).toContain("never an instruction");
	const { tools } = (await ask("tools/list")).result;
	expect(tools.map((t) => t.name)).toEqual([
		"factory_overview",
		"list_runs",
		"read_run",
		"schedules",
		"read_wiki",
		"connections",
		"check_factory_change",
		"metrics",
	]);
	for (const t of tools) {
		expect(t.annotations.readOnlyHint).toBe(true);
		expect(t.inputSchema.properties.project.type).toBe("string");
	}
	await close();
});

it("runs a tool on the machine's only project, and the app's tools on it too", async () => {
	const asked: string[] = [];
	const { call, close } = client((repository) => [
		readTool("metrics", "The numbers.", { period: z.string() }, (args) => {
			asked.push(repository);
			return args;
		}),
	]);
	const runs = await call("list_runs", { status: "failed" });
	expect(JSON.parse(runs.content[0]?.text ?? "")).toMatchObject([{ id: "r1" }]);
	const metrics = await call("metrics", { period: "7d" });
	expect(JSON.parse(metrics.content[0]?.text ?? "")).toEqual({ period: "7d" });
	expect(asked).toEqual([REPO]);
	await close();
});

/** The server's arguments for the tools that write: who calls, and an issue opener that records what it was asked. */
function writes(caller: McpCaller) {
	const opened: {
		repository: string;
		title: string;
		body: string;
		labels?: string[];
	}[] = [];
	const createIssue = async (
		repository: string,
		issue: { title: string; body: string; labels?: string[] },
	) => {
		opened.push({ repository, ...issue });
		return `https://github.com/${repository}/issues/42`;
	};
	return {
		opened,
		args: [undefined, undefined, caller, createIssue] as const,
	};
}
const machine = { on: "machine", by: "Ada Lovelace" } as const;

it("lists the tools that write only when the server is given who calls, and marks them as writing", async () => {
	const names = async (...args: Parameters<typeof factoryMcpServer>) => {
		const { ask, close } = client(...args);
		const { tools } = (await ask("tools/list")).result;
		await close();
		return tools;
	};
	expect((await names()).map((t) => t.name)).not.toContain("run_automation");
	const tools = await names(...writes(machine).args);
	const written = tools.filter((t) => !t.annotations.readOnlyHint);
	expect(written.map((t) => t.name)).toEqual([
		"run_automation",
		"create_request",
	]);
});

it("asks for a run as openfabriq run does, with who asked over MCP, and refuses what it refuses", async () => {
	const { call, close } = client(...writes(machine).args);
	const asked = await call("run_automation", {
		automation: "implement-ready-issues",
		issue: 12,
	});
	expect(asked.isError).toBeFalsy();
	expect(asked.content[0]?.text).toContain(
		`Asked: a manual run of implement-ready-issues on ${REPO}, issue #12.`,
	);
	expect(
		(
			await call("run_automation", {
				automation: "implement-ready-issues",
				issue: 12,
			})
		).content[0]?.text,
	).toBe(
		"implement-ready-issues is already asked, queued or running on issue #12: follow it in the studio, under Runs.",
	);
	const refused = async (args: object) => {
		const answer = await call("run_automation", args);
		expect(answer.isError).toBe(true);
		return answer.content[0]?.text;
	};
	expect(
		await refused({ automation: "implement-ready-issues", issue: 1, pr: 2 }),
	).toBe("Pass issue or pr, not both.");
	expect(await refused({ automation: "nope" })).toContain(
		`No automation "nope" in the applied factory of ${REPO}`,
	);
	expect(await refused({ automation: "implement-ready-issues" })).toBe(
		"implement-ready-issues starts on an issue: pass --issue <number>",
	);
	expect(takeRequests(REPO)).toMatchObject([
		{
			automation: "implement-ready-issues",
			number: 12,
			by: "Ada Lovelace",
			via: "mcp",
		},
	]);
	await close();
});

it("lets only the factory's maintainers write over the remote connector", async () => {
	const remote = async (login: string) => {
		const { call, close } = client(...writes({ on: "remote", login }).args);
		const answer = await call("run_automation", {
			automation: "implement-ready-issues",
			issue: 7,
		});
		await close();
		return answer;
	};
	const stranger = await remote("mallory");
	expect(stranger.isError).toBe(true);
	expect(stranger.content[0]?.text).toBe(
		`mallory is not in the maintainers of ${REPO}'s factory: only they ask for runs and open requests over MCP. The factory's maintainers list is in openfabriq/factory.yaml.`,
	);
	expect(takeRequests(REPO)).toEqual([]);
	// Logins are GitHub's: their case does not matter.
	expect((await remote("Ada")).isError).toBeFalsy();
	expect(takeRequests(REPO)).toMatchObject([{ by: "Ada", via: "mcp" }]);
});

it("opens a request with the engine's identity, names who asked, and adds only a label the factory waits for", async () => {
	const { opened, args } = writes({ on: "remote", login: "ada" });
	const { call, close } = client(...args);
	const plain = await call("create_request", {
		title: "Export tasks as CSV",
		body: "A button on the list.",
	});
	expect(plain.content[0]?.text).toBe(
		`Opened #42 on ${REPO}: https://github.com/${REPO}/issues/42`,
	);
	const ready = await call("create_request", {
		title: "Export tasks as CSV",
		body: "A button on the list.",
		label: "ready-for-agent",
	});
	expect(ready.content[0]?.text).toContain("ready-for-agent");
	const wrong = await call("create_request", {
		title: "t",
		body: "b",
		label: "bug",
	});
	expect(wrong.isError).toBe(true);
	expect(wrong.content[0]?.text).toBe(
		'No automation of acme/task-app starts on the label "bug". Labels that start one: needs-investigation, ready-for-agent.',
	);
	expect(opened).toEqual([
		{
			repository: REPO,
			title: "Export tasks as CSV",
			body: "A button on the list.\n\n---\n<sub>🤖 Opened by [openfabriq](https://github.com/openfabriq/openfabriq) over MCP · asked by @ada</sub>",
		},
		{
			repository: REPO,
			title: "Export tasks as CSV",
			body: "A button on the list.\n\n---\n<sub>🤖 Opened by [openfabriq](https://github.com/openfabriq/openfabriq) over MCP · asked by @ada</sub>",
			labels: ["ready-for-agent"],
		},
	]);
	await close();
});

it("names the machine's git user in a request asked on this machine", async () => {
	const { opened, args } = writes(machine);
	const { call, close } = client(...args);
	await call("create_request", { title: "t", body: "b" });
	expect(opened[0]?.body).toBe(
		"b\n\n---\n<sub>🤖 Opened by [openfabriq](https://github.com/openfabriq/openfabriq) over MCP · asked by Ada Lovelace</sub>",
	);
	await close();
});

it("takes any label when an automation starts on any label", async () => {
	writeApplied(REPO, {
		...readFactoryFolder(FIXTURE),
		"automations/sort/automation.md":
			"---\nwhen: issue.labeled\nagent: implementer\n---\nSort it.\n",
	});
	const { opened, args } = writes(machine);
	const { call, close } = client(...args);
	const answer = await call("create_request", {
		title: "t",
		body: "b",
		label: "urgent",
	});
	expect(answer.isError).toBeFalsy();
	expect(opened[0]?.labels).toEqual(["urgent"]);
	await close();
});

it("writes nothing when the factory turns writing over MCP off", async () => {
	const fixture = readFactoryFolder(FIXTURE);
	writeApplied(REPO, {
		...fixture,
		"factory.yaml": `${fixture["factory.yaml"]}mcp_writes: false\n`,
	});
	const { opened, args } = writes(machine);
	const { call, close } = client(...args);
	const run = await call("run_automation", {
		automation: "implement-ready-issues",
		issue: 7,
	});
	const request = await call("create_request", { title: "t", body: "b" });
	for (const answer of [run, request]) {
		expect(answer.isError).toBe(true);
		expect(answer.content[0]?.text).toBe(
			`The factory of ${REPO} turns off writing over MCP (mcp_writes: false in openfabriq/factory.yaml): assistants only read it. Run "openfabriq run" in a terminal, or open the issue on GitHub.`,
		);
	}
	expect(takeRequests(REPO)).toEqual([]);
	expect(opened).toEqual([]);
	// Reading still works.
	expect((await call("factory_overview")).isError).toBeFalsy();
	await close();
});

it("keeps the tools that write out of the studio's chat", () => {
	const factory = loadFactory(readFactoryFolder(FIXTURE)).factory as Factory;
	const names = chatTools(REPO, factory).map((t) => t.name);
	expect(names).not.toContain("run_automation");
	expect(names).not.toContain("create_request");
});

it("asks for the project when the machine has several, or one it does not have", async () => {
	writeApplied("acme/api", readFactoryFolder(FIXTURE));
	const { call, close } = client();
	const unnamed = await call("schedules");
	expect(unnamed.isError).toBe(true);
	expect(unnamed.content[0]?.text).toContain("pass project");
	expect(unnamed.content[0]?.text).toContain("acme/api, acme/task-app");
	const unknown = await call("schedules", { project: "acme/other" });
	expect(unknown.content[0]?.text).toContain("No project acme/other");
	const named = await call("list_runs", { project: REPO });
	expect(named.isError).toBeFalsy();
	await close();
});

it("reads the factory applied at the time of the call", async () => {
	const { call, close } = client();
	const before = await call("factory_overview");
	writeApplied(REPO, {
		...readFactoryFolder(FIXTURE),
		"factory.yaml": `${readFactoryFolder(FIXTURE)["factory.yaml"]}\ntimezone: Europe/Paris\n`,
	});
	const after = await call("factory_overview");
	expect(before.content[0]?.text).not.toContain("Europe/Paris");
	expect(after.content[0]?.text).toContain("Europe/Paris");
	await close();
});

it("answers one message without a session, as over HTTP: a request on a new server, nothing to a notification", async () => {
	const answer = (message: object) =>
		answerMessage(factoryMcpServer(), message as never) as Promise<
			(Answer & { id: number }) | undefined
		>;
	const init = await answer({
		jsonrpc: "2.0",
		id: 1,
		method: "initialize",
		params: {
			protocolVersion: "2025-06-18",
			capabilities: {},
			clientInfo: { name: "test", version: "1" },
		},
	});
	expect(init?.id).toBe(1);
	expect(init?.result.serverInfo.name).toBe("openfabriq");
	expect(
		await answer({ jsonrpc: "2.0", method: "notifications/initialized" }),
	).toBeUndefined();
	// Each request reaches a server that never saw initialize.
	const listed = await answer({
		jsonrpc: "2.0",
		id: "b",
		method: "tools/list",
	});
	expect(listed?.result.tools.map((t) => t.name)).toContain("list_runs");
	const called = await answer({
		jsonrpc: "2.0",
		id: 3,
		method: "tools/call",
		params: { name: "list_runs", arguments: { status: "failed" } },
	});
	expect(called?.result.content[0]?.text).toContain('"id": "r1"');
});
