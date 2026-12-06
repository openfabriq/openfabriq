// Tries models that name a provider on a real task through the Pi adapter, with no GitHub and no engine:
// a fresh repository with a failing test, a worktree like the engine's, the real file guard and shell
// sandbox, a check at the agent's stop, and an add_comment output. Each model is billed to its provider.
//
// pnpm build, then:
// node --experimental-strip-types --no-warnings packages/runner/scripts/try-model.ts openai-codex/gpt-6-luna [more models…]
//
// Logins (a ChatGPT plan, GitHub Copilot…) come from ~/.openfabriq/pi-auth.json, keys from the
// environment (OPENAI_API_KEY, OPENROUTER_API_KEY, GEMINI_API_KEY…), as for the engine.

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { namesProvider } from "@openfabriq/core";
import { z } from "zod";
import { piAgent } from "../dist/agent/pi.js";
import { credentialFreeEnv, engineTool } from "../dist/index.js";
import { worktreeGit } from "../dist/workspace/hardened-git.js";

const models = process.argv.slice(2);
if (models.length === 0) {
	console.error("Usage: try-model.ts <provider>/<model> [more…]");
	process.exit(1);
}

const git = (cwd: string, ...args: string[]) =>
	execFileSync(
		"git",
		["-c", "user.email=try@example.com", "-c", "user.name=try", ...args],
		{
			cwd,
			encoding: "utf8",
		},
	);

/** A repository whose test fails, and a worktree of it, as the engine checks a branch out. */
function workspace() {
	const root = mkdtempSync(join(tmpdir(), "openfabriq-try-"));
	const clone = join(root, "clone");
	execFileSync("mkdir", [clone]);
	git(clone, "init", "-q", "-b", "main");
	writeFileSync(
		join(clone, "price.js"),
		"// The price of `quantity` items at `unit` each, with 10% off from 10 items.\nexport function price(unit, quantity) {\n\tconst total = unit * quantity;\n\treturn quantity > 10 ? total * 0.9 : total;\n}\n",
	);
	writeFileSync(
		join(clone, "test.js"),
		'import assert from "node:assert";\nimport { price } from "./price.js";\nassert.equal(price(2, 3), 6);\nassert.equal(price(1, 10), 9);\nassert.equal(price(1, 20), 18);\nconsole.log("ok");\n',
	);
	writeFileSync(join(clone, "package.json"), '{ "type": "module" }\n');
	git(clone, "add", ".");
	git(clone, "commit", "-qm", "price");
	const cwd = join(root, "worktree");
	git(clone, "worktree", "add", "-q", "-b", "fix", cwd);
	return { root, clone, cwd };
}

const testPasses = (cwd: string) =>
	spawnSync("node", ["test.js"], { cwd, encoding: "utf8" }).status === 0;

for (const model of models) {
	console.log(`\n=== ${model}`);
	if (!namesProvider(model)) {
		console.log(
			"refused: a model without a provider runs on Claude Code, not Pi",
		);
		continue;
	}
	const { root, clone, cwd } = workspace();
	const comments: string[] = [];
	let checks = 0;
	const started = Date.now();
	const result = await piAgent({
		prompt:
			"The test fails: `node test.js`. Fix price.js so it passes, run the test in the shell to confirm, commit your change with git, then post a short comment saying what was wrong.",
		instructions:
			"You work on a repository for openfabriq. Change only what the task needs.",
		cwd,
		git: (args) => worktreeGit(clone, cwd, args),
		model,
		tools: ["read", "edit", "shell"],
		network: [],
		outputs: {
			tools: [
				engineTool({
					name: "add_comment",
					description: "Post a comment on the issue.",
					schema: { body: z.string() },
					run: async ({ body }) => {
						comments.push(body);
						return { text: "Recorded." };
					},
				}),
			],
			propose: () => {},
		},
		stop: {
			check: async () => {
				checks++;
				return testPasses(cwd)
					? undefined
					: "The check failed: `node test.js` does not pass yet.";
			},
			afterTool: () => {},
		},
		budgetUsd: 0.5,
		timeoutMs: 5 * 60_000,
		env: credentialFreeEnv({ name: "try", email: "try@example.com" }),
		transcript: join(root, "transcript.jsonl"),
		onStep: (step) =>
			console.log(
				`  · ${[step.title, step.detail].filter(Boolean).join(": ")}`,
			),
	});
	const steps = readFileSync(join(root, "transcript.jsonl"), "utf8")
		.trim()
		.split("\n").length;
	console.log(
		JSON.stringify(
			{
				status: result.status,
				...(result.reason ? { reason: result.reason } : {}),
				served: result.model,
				costUsd: Number(result.costUsd.toFixed(4)),
				turns: result.turns,
				tokens: result.tokens,
				seconds: Math.round((Date.now() - started) / 1000),
				checksAtStop: checks,
				testPasses: testPasses(cwd),
				committed:
					git(cwd, "log", "--oneline", "main..fix").trim() || "nothing",
				comments,
				transcript: `${join(root, "transcript.jsonl")} (${steps} lines)`,
			},
			null,
			2,
		),
	);
}
