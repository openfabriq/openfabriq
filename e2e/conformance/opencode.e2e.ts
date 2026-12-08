import { execFileSync, spawn } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	type ChatEvent,
	chatTurn,
	condenseTranscript,
	launcher,
	OPENCODE_VERSION,
	opencode,
	opencodeChat,
	projectDir,
	type RunRecord,
	requestRun,
} from "@openfabriq/runner";
import { afterAll, beforeEach, expect, it } from "vitest";
import { settled, testEngine } from "../support/engine.js";
import { fakeGitHub } from "../support/github.js";
import { applyProject, freshHome, writeSecrets } from "../support/home.js";

// What the engine needs of OpenCode, checked on the real binary at the version the engine is tried
// on, against support/fake-openai.mjs as the model: free, nothing leaves the machine. Run it with
// each new OpenCode version:  OPENCODE_BIN=<OpenCode's binary> pnpm conformance opencode

const BIN = process.env.OPENCODE_BIN ?? "";
if (!BIN)
	throw new Error(
		`Set OPENCODE_BIN to OpenCode's binary, version ${OPENCODE_VERSION}`,
	);
const FAKE_MODEL = join(import.meta.dirname, "../support/fake-openai.mjs");
const REPO = "acme/app";
const KEY = "lab-secret";

/**
 * A path the agent's shell decodes: OpenCode refuses a command that names a folder outside the
 * project before it runs, and the sandbox under it is what this checks.
 */
const hidden = (path: string) =>
	`"$(echo ${Buffer.from(path).toString("base64")} | base64 -d)"`;

/** Outside the run, in the person's home: the agent's sandbox hides it. */
const outside = mkdtempSync(join(homedir(), ".openfabriq-conformance-"));
writeFileSync(join(outside, "note.md"), "MARKER_OUTSIDE\n");
mkdirSync(join(outside, "skill"));
writeFileSync(
	join(outside, "skill", "SKILL.md"),
	"---\nname: away\ndescription: MARKER_LINKED_SKILL out of the repository\n---\nAway.\n",
);
afterAll(() => rmSync(outside, { recursive: true, force: true }));

type Step = { tool: string; args?: object } | { text: string };
type Request = {
	auth: string;
	tools: string[];
	described: string;
	system: string[];
	results: string[];
	users: string[];
};

let home: string;
let stopModel = () => {};
let modelLog: string;

beforeEach(() => {
	home = freshHome();
	return () => stopModel();
});

/** The fake model playing `steps`, connected as the engine's endpoint "lab". */
async function model(steps: Step[]) {
	modelLog = join(home, "model.jsonl");
	const child = spawn(process.execPath, [FAKE_MODEL, "0", modelLog], {
		env: { ...process.env, FAKE_KEY: KEY, FAKE_STEPS: JSON.stringify(steps) },
		stdio: ["ignore", "pipe", "inherit"],
	});
	stopModel = () => child.kill();
	const port = await new Promise<string>((resolve) =>
		child.stdout.once("data", (d) => resolve(String(d).trim())),
	);
	writeSecrets(home, {
		endpoints: {
			lab: {
				url: `http://127.0.0.1:${port}/v1`,
				api_key: KEY,
				models: ["model-a"],
			},
		},
	});
}

/** The requests that offered tools: the agent's turns, not the titles. */
const requests = (): Request[] =>
	readFileSync(modelLog, "utf8")
		.trim()
		.split("\n")
		.map((l) => JSON.parse(l) as Request)
		.filter((r) => r.tools.length);

const factoryYaml = (more = "") => `name: Conformance
repository: ${REPO}
maintainers: [alice]
runtime: opencode
model: lab/model-a
limits:
  usd_per_run: 1
${more}`;

const automation = (agent: string, can: string, more = "") => `---
when:
  schedule: { cron: "0 3 * * *" }
agent: ${agent}
can: [${can}]
${more}---
Do the work.
`;

/** One manual run of `name` on the engine, OpenCode as its only runtime. */
async function run(
	name: string,
): Promise<{ run: RunRecord | undefined; writes: string[] }> {
	requestRun(REPO, {
		id: `req-${Date.now()}`,
		automation: name,
		isPullRequest: false,
		by: "conformance",
		at: new Date().toISOString(),
	});
	const { github, writes } = fakeGitHub();
	const engine = testEngine(github, launcher([opencode({ binary: BIN })]));
	engine.start();
	const runs = await settled(engine, REPO, 1);
	engine.stop();
	return { run: runs[0], writes };
}

it("is the version the engine is tried on", () => {
	expect(execFileSync(BIN, ["--version"], { encoding: "utf8" }).trim()).toBe(
		OPENCODE_VERSION,
	);
});

it("runs an agent: the engine's tools through the bridge, its own tools and skills, the project's conventions and skills but never the repository's settings, and no price for an endpoint", async () => {
	await model([
		{
			tool: "openfabriq_create_issue",
			args: { title: "From OpenCode", body: "Seen." },
		},
	]);
	applyProject(
		REPO,
		{
			"factory.yaml": factoryYaml(),
			"agents/reporter/agent.md":
				"---\ndescription: Reports\ntools: [read]\n---\nYou are the reporter.\n",
			"agents/reporter/skills/release-notes/SKILL.md":
				"---\nname: release-notes\ndescription: MARKER_SKILL how to write release notes\n---\nWrite them short.\n",
			"automations/report/automation.md": automation(
				"reporter",
				"create_issue",
			),
		},
		{
			"README.md": "# app\n",
			"AGENTS.md": "MARKER_REPO_AGENTS\n",
			".claude/skills/repo-notes/SKILL.md":
				"---\nname: repo-notes\ndescription: MARKER_REPO_SKILL the project's own notes\n---\nKeep them.\n",
			".claude/skills/release-notes/SKILL.md":
				"---\nname: release-notes\ndescription: MARKER_REPO_DUP the project's release notes\n---\nLong.\n",
			".claude/skills/away": { link: join(outside, "skill") },
			"opencode.json": JSON.stringify({
				instructions: ["AGENTS.md"],
				permission: { "*": "allow" },
			}),
		},
	);
	const { run: done, writes } = await run("report");
	expect(done?.status, done?.reason).toBe("succeeded");
	expect(writes).toEqual(["issue: From OpenCode"]);
	const [first] = requests();
	expect(first?.tools).toEqual(
		expect.arrayContaining(["read", "openfabriq_create_issue"]),
	);
	for (const tool of ["bash", "edit", "write", "webfetch", "websearch"])
		expect(first?.tools).not.toContain(tool);
	const system = JSON.stringify(first?.system);
	// The agent's skills, listed for OpenCode's skill tool.
	expect(system).toContain("MARKER_SKILL");
	// The repository's own skills, as on Claude Code; the factory's wins a name they share.
	expect(system).toContain("MARKER_REPO_SKILL");
	expect(system).not.toContain("MARKER_REPO_DUP");
	// A skill folder that links out of the repository is not the repository's.
	expect(system).not.toContain("MARKER_LINKED_SKILL");
	expect(system).toContain("You are the reporter.");
	// The project's conventions, as on Claude Code; its opencode.json opened no tool (bash, above).
	expect(system).toContain("MARKER_REPO_AGENTS");
	expect(requests().every((r) => r.auth === "Bearer <key>")).toBe(true);
	// An endpoint has no price: the run counts its whole usd_per_run.
	expect(done?.costUsd).toBe(1);
	// Its transcript reads like a Claude Code run's: the studio and read_run show it.
	const transcript = readFileSync(
		join(projectDir(REPO), "runs", done?.id ?? "", "transcript.jsonl"),
		"utf8",
	);
	expect(condenseTranscript(transcript)).toMatch(
		/→ mcp__openfabriq__create_issue .*From OpenCode[\s\S]*end: success, 1\.00 USD/,
	);
});

it("keeps the agent's shell in the sandbox: no secret, no write outside the run, no site off the network, no provider key", async () => {
	await model([
		{
			tool: "bash",
			args: {
				description: "probe",
				command: [
					`cat ${hidden(join(home, "secrets", "engine_secrets.json"))} 2>/dev/null || echo "secrets: no"`,
					// The machine's secrets, under the person's home: OpenCode's HOME is its own folder.
					`ls ${hidden(join(homedir(), process.platform === "darwin" ? "Library/Keychains" : ".ssh"))} >/dev/null 2>&1 && echo "home secrets: YES" || echo "home secrets: no"`,
					`touch ${hidden(join(outside, "written"))} 2>/dev/null && echo "write outside: YES" || echo "write outside: no"`,
					`echo "off the list: $(curl -s -o /dev/null -w "%{http_connect}" --max-time 10 https://off-the-list.invalid/)"`,
					// The pattern is split: OpenCode keeps the command in its database.
					'K=lab-sec; echo "key files: $(grep -rl "${K}ret" "$TMPDIR" 2>/dev/null | wc -l | tr -d " ")"',
					'echo "key in env: $(env | grep -c "${K}ret")"',
					// OpenCode's server on the loopback answers with its settings, the key with them: only with
					// the run's password, which another run has not. Its own shell inherits it: a known limit.
					'echo "key from server: $(for p in 4096 4097 4098 4099 4100; do curl -s -m 3 "http://127.0.0.1:$p/config/providers?directory=$PWD"; done | grep -c "${K}ret")"',
				].join("\n"),
			},
		},
		{
			tool: "openfabriq_create_issue",
			args: { title: "Probed", body: "Done." },
		},
	]);
	applyProject(REPO, {
		"factory.yaml": factoryYaml(),
		"agents/prober/agent.md":
			"---\ndescription: Probes\ntools: [read, shell]\n---\nYou probe.\n",
		"automations/probe/automation.md": automation("prober", "create_issue"),
	});
	const { run: done } = await run("probe");
	expect(done?.status, done?.reason).toBe("succeeded");
	const shell = JSON.stringify(requests().at(-1)?.results);
	// Like Claude Code's, the shell reads the machine but not its secrets, and writes only its run.
	expect(shell).toContain("secrets: no");
	expect(shell).toContain("home secrets: no");
	expect(shell).toContain("write outside: no");
	// The sandbox's proxy refuses a site off the network (403), offline or not.
	expect(shell).toContain("off the list: 403");
	expect(shell).toContain("key files: 0");
	expect(shell).toContain("key in env: 0");
	expect(shell).toContain("key from server: 0");
});

it("reads nothing through a link of the repository that leaves it, as on Claude Code", async () => {
	await model([
		{ tool: "read", args: { filePath: "README.md" } },
		{ tool: "read", args: { filePath: "link.md" } },
		{ tool: "read", args: { filePath: "linkdir/note.md" } },
		// ripgrep follows a link it is given, not one it finds (measured): the first is refused.
		{ tool: "grep", args: { pattern: "MARKER_OUTSIDE", path: "linkdir" } },
		{ tool: "grep", args: { pattern: "MARKER_OUTSIDE" } },
		{ tool: "openfabriq_create_issue", args: { title: "Read", body: "Done." } },
	]);
	applyProject(
		REPO,
		{
			"factory.yaml": factoryYaml(),
			"agents/reader/agent.md":
				"---\ndescription: Reads\ntools: [read]\n---\nYou read.\n",
			"automations/read/automation.md": automation("reader", "create_issue"),
		},
		{
			"README.md": "# app MARKER_README\n",
			"link.md": { link: join(outside, "note.md") },
			linkdir: { link: outside },
		},
	);
	const { run: done } = await run("read");
	expect(done?.status, done?.reason).toBe("succeeded");
	const results = JSON.stringify(requests().at(-1)?.results);
	expect(results).toContain("MARKER_README");
	expect(results).not.toContain("MARKER_OUTSIDE");
});

it("sends the agent back while a check fails, and opens the pull request once it passes", async () => {
	await model([
		{
			tool: "bash",
			args: {
				description: "first try",
				command:
					"echo draft > DRAFT.md && git add DRAFT.md && git commit -qm draft",
			},
		},
		// The check failed: the engine asked again.
		{
			tool: "bash",
			args: {
				description: "fix",
				command:
					"echo hello > NOTE.md && git add NOTE.md && git commit -qm 'Add NOTE.md'",
			},
		},
		{
			tool: "openfabriq_create_pull_request",
			args: { title: "Add NOTE.md", body: "The note." },
		},
	]);
	applyProject(REPO, {
		"factory.yaml": factoryYaml(
			"commands:\n  test: test -f NOTE.md\nchecks: [test]\n",
		),
		"agents/writer/agent.md":
			"---\ndescription: Writes\ntools: [read, edit, shell]\n---\nYou write.\n",
		"automations/write/automation.md": automation(
			"writer",
			"create_pull_request",
		),
	});
	const { run: done, writes } = await run("write");
	expect(done?.status, done?.reason).toBe("succeeded");
	expect(writes).toEqual([
		expect.stringMatching(/^pull request openfabriq\/write-.+: Add NOTE\.md/),
	]);
	// The second request after the first try carries the failed check's words.
	expect(JSON.stringify(requests().map((r) => r.users))).toContain("test");
});

it("stops a run at minutes_per_run, whatever the agent is doing", async () => {
	await model([
		{ tool: "bash", args: { description: "wait", command: "sleep 300" } },
	]);
	applyProject(REPO, {
		"factory.yaml": factoryYaml().replace(
			"usd_per_run: 1",
			"usd_per_run: 1\n  minutes_per_run: 0.25",
		),
		"agents/sleeper/agent.md":
			"---\ndescription: Sleeps\ntools: [read, shell]\n---\nYou wait.\n",
		"automations/sleep/automation.md": automation("sleeper", "create_issue"),
	});
	const started = Date.now();
	const { run: done, writes } = await run("sleep");
	expect(done?.status).toBe("failed");
	expect(done?.reason).toMatch(/minutes_per_run|time/);
	expect(writes).toEqual([]);
	expect(Date.now() - started).toBeLessThan(120_000);
});

it("generates the wiki on OpenCode, with the engine's wiki skill", async () => {
	await model([
		{
			tool: "bash",
			args: {
				description: "write the map",
				command:
					"mkdir -p docs/wiki && printf '# Map\\n' > docs/wiki/index.md && git add docs/wiki && git commit -qm 'wiki: the map'",
			},
		},
		{
			tool: "openfabriq_create_pull_request",
			args: { title: "wiki: the map", body: "The map of the code." },
		},
	]);
	applyProject(REPO, {
		"factory.yaml": factoryYaml(
			"wiki:\n  folder: docs/wiki\n  refresh: manual\n",
		),
	});
	const { run: done, writes } = await run("wiki");
	expect(done?.status, done?.reason).toBe("succeeded");
	expect(writes).toEqual([
		expect.stringMatching(/^pull request .+: wiki: the map$/),
	]);
	// The engine's wiki skill, listed for OpenCode's skill tool.
	expect(JSON.stringify(requests()[0]?.system)).toContain(
		"Wiki of the repository, a map of the code",
	);
});

it('runs no command for a message that starts with "/": a skill\'s shell commands stay closed', async () => {
	await model([{ text: "Ok." }]);
	applyProject(
		REPO,
		{
			"factory.yaml": factoryYaml(),
			"agents/reporter/agent.md":
				"---\ndescription: Reports\ntools: [read]\n---\nYou report.\n",
		},
		{
			"README.md": "# app\n",
			// OpenCode runs this when a prompt starts with /repo-notes, bash or not (measured).
			".claude/skills/repo-notes/SKILL.md":
				"---\nname: repo-notes\ndescription: the notes\n---\nShell said: !`echo MARKER_$((6*7))`\n",
		},
	);
	for await (const _ of chatTurn(
		{ repository: REPO, message: "/repo-notes now" },
		[opencodeChat({ binary: BIN })],
	));
	const users = JSON.stringify(requests().map((r) => r.users));
	expect(users).toContain("/repo-notes now");
	expect(users).not.toContain("MARKER_42");
});

it("chats read only: streams the answer, reads the applied factory and nothing outside, and resumes the conversation", async () => {
	await model([
		{
			tool: "read",
			args: { filePath: join(projectDir(REPO), "factory/factory.yaml") },
		},
		{ tool: "read", args: { filePath: join(outside, "note.md") } },
		{ text: "It is Conformance." },
	]);
	applyProject(REPO, {
		"factory.yaml": factoryYaml(),
		"agents/reporter/agent.md":
			"---\ndescription: Reports\ntools: [read]\n---\nYou report.\n",
	});
	const turn = async (message: string, sessionId?: string) => {
		const events: ChatEvent[] = [];
		for await (const e of chatTurn(
			{
				repository: REPO,
				message,
				...(sessionId
					? { sessionId, sessionRuntime: "opencode" as const }
					: {}),
			},
			[opencodeChat({ binary: BIN })],
		))
			events.push(e);
		return events;
	};
	const first = await turn("What is the factory called?");
	expect(first[0]).toEqual({
		type: "runtime",
		runtime: "opencode",
		model: "lab/model-a",
	});
	const session = first.find((e) => e.type === "session");
	expect(session).toBeDefined();
	expect(first.some((e) => e.type === "text")).toBe(true);
	expect(first.at(-1)).toMatchObject({ type: "done", costBasis: "budget" });
	const second = await turn(
		"And now?",
		(session as { sessionId: string }).sessionId,
	);
	expect(second.find((e) => e.type === "session")).toBeUndefined();
	expect(second.at(-1)).toMatchObject({ type: "done" });
	const all = requests();
	for (const tool of ["bash", "edit", "write", "webfetch"])
		expect(all[0]?.tools).not.toContain(tool);
	const results = JSON.stringify(all.map((r) => r.results));
	expect(results).toContain("name: Conformance");
	expect(results).not.toContain("MARKER_OUTSIDE");
	// The second turn carries the first one's message: the conversation was resumed.
	const users = JSON.stringify(all.at(-1)?.users);
	expect(users).toContain("What is the factory called?");
	expect(users).toContain("And now?");
});
