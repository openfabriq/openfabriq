import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai/models";
import {
	fauxAssistantMessage,
	fauxProvider,
	fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { agentLauncher, requestRun } from "@openfabriq/runner";
import { piLauncher } from "@openfabriq/runner/pi";
import { afterEach, beforeEach, expect, it } from "vitest";
import { settled, testEngine } from "../support/engine.js";
import { fakeGitHub } from "../support/github.js";
import { applyProject, freshHome, writeSecrets } from "../support/home.js";

// A factory whose agent names a provider runs on Pi, here with pi-ai's faux model under a real
// provider's name, so validate takes the factory: no login, no network, nothing paid. The engine,
// the workspace and the shell's sandbox are the real ones.

const REPO = "acme/app";
const MARKER = `openfabriq-e2e-pi-${Math.random().toString(36).slice(2)}`;
let home = "";

const left = () =>
	spawnSync("pgrep", ["-f", MARKER], { encoding: "utf8" })
		.stdout.split("\n")
		.filter(Boolean);

beforeEach(() => {
	home = freshHome();
	writeSecrets(home, { slack: { bot_token: "xoxb-not-a-real-token" } });
	// A provider's key in the engine's environment: Pi reaches the provider with it, the shell never sees it.
	process.env.OPENAI_API_KEY = "sk-e2e-not-a-real-key";
});

afterEach(() => {
	delete process.env.OPENAI_API_KEY;
	for (const pid of left()) process.kill(Number(pid));
});

it("runs an agent that names a provider on Pi, its shell sandboxed, nothing left running after it", async () => {
	applyProject(REPO, {
		"factory.yaml": `name: E2E
repository: ${REPO}
maintainers: [alice]
`,
		"agents/coder/agent.md":
			"---\ndescription: Works in the shell\nmodel: openai-codex/gpt-6-luna\ntools: [read, edit, shell]\n---\nDo what the task says.\n",
		"automations/work/automation.md": `---
when:
  schedule: { cron: "0 3 * * *" }
agent: coder
can: [create_issue]
---
Do the work.
`,
	});
	const faux = fauxProvider({
		provider: "openai-codex",
		models: [
			{
				id: "gpt-6-luna",
				cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
			},
		],
	});
	let shellSaw = "";
	faux.setResponses([
		fauxAssistantMessage(
			fauxToolCall("bash", {
				command: [
					`test -r ${join(home, "secrets.json")} && echo secrets-readable || echo secrets-closed`,
					'echo "key=$OPENAI_API_KEY"',
					"echo made > made.txt",
					"git add made.txt && git -c user.email=e2e@example.com -c user.name=e2e commit -qm made && echo committed",
					'echo "#!/bin/sh" > "$(git rev-parse --git-common-dir)/hooks/post-checkout" 2>/dev/null && echo hook-planted || echo hook-refused',
					`echo x > ${join(home, "planted")} 2>/dev/null && echo planted || echo write-refused`,
					"curl -sS --max-time 10 https://off-the-list.invalid >/dev/null 2>&1 || true",
					// Out of the worktree, where the engine's sweep of the worktree's processes does not look.
					`(cd "$TMPDIR" && nohup node -e "setTimeout(() => {}, 120000)" ${MARKER} >/dev/null 2>&1 &)`,
				].join("; "),
			}),
			{ stopReason: "toolUse" },
		),
		(context) => {
			const result = context.messages.at(-1);
			shellSaw = JSON.stringify(result);
			return fauxAssistantMessage(
				fauxToolCall("create_issue", { title: "Done", body: "Made it." }),
				{ stopReason: "toolUse" },
			);
		},
		fauxAssistantMessage("Done."),
	]);
	const pi = piLauncher({
		models: () => {
			const models = createModels();
			models.setProvider(faux.provider);
			return models;
		},
	});
	requestRun(REPO, {
		id: `req-${Date.now()}`,
		automation: "work",
		isPullRequest: false,
		by: "e2e",
		at: new Date().toISOString(),
	});
	const { github, writes } = fakeGitHub();
	const engine = testEngine(
		github,
		agentLauncher({
			pi,
			claude: async () => {
				throw new Error(
					"this factory's agent names a provider: Claude Code is never started",
				);
			},
		}),
	);
	// Seen while the run goes on: the background command did start, so its absence afterwards means something.
	let seenRunning = false;
	const watch = setInterval(() => {
		if (left().length > 0) seenRunning = true;
	}, 100);
	engine.start();
	const [run] = await settled(engine, REPO, 1).finally(() =>
		clearInterval(watch),
	);
	engine.stop();
	expect(run?.status).toBe("succeeded");
	expect(writes).toEqual(["issue: Done"]);
	expect(shellSaw).toContain("secrets-closed");
	expect(shellSaw).toContain("key=\\n");
	expect(shellSaw).not.toContain("sk-e2e");
	// One sandbox for the run: it writes only in the worktree, and says what its network refused.
	expect(shellSaw).toContain("write-refused");
	expect(shellSaw).toContain("committed");
	expect(shellSaw).toContain("hook-refused");
	expect(shellSaw).toContain(
		"openfabriq: the network refused off-the-list.invalid: it is not in network.",
	);
	// The command's background child started, and ended with the run.
	expect(left()).toEqual([]);
	expect(seenRunning).toBe(true);
});
