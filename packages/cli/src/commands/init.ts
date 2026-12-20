import { spawn } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { isOneOf, RUNTIMES, type Runtime, suggested } from "@openfabriq/core";
import { exec, findOnPath } from "@openfabriq/runner";
import { PATHS } from "../paths.js";
import type { CommandResult } from "../result.js";
import { canAsk } from "../ui.js";

export const WITHOUT_AGENT = `openfabriq init sets up your factory in a conversation with Claude Code or OpenCode. It needs an interactive terminal and the claude command (https://claude.com/claude-code) or the opencode command (https://opencode.ai) on your PATH.
Without them, copy an example instead: openfabriq init --example 01-quickstart (the others are in the examples/ folder of openfabriq).`;

/** The agents init can hold the conversation with, by their runtime's name in factory.yaml. */

type InitChoice =
	| { mode: "example"; example: string }
	| { mode: "claude"; args: string[] }
	| { mode: "opencode"; args: string[]; env: Record<string, string> }
	| { mode: "unavailable"; output: string };

/** Whether `name` is a command on the PATH. */
const commandOnPath = (name: string) => findOnPath(name) !== undefined;

/**
 * Which agent holds init's conversation: the one --runtime names, else Claude Code when it is
 * installed, else OpenCode when it is, else Claude Code, whose absence init then explains.
 */
export function initRuntime(
	flag: string | undefined,
	installed: (command: string) => boolean = commandOnPath,
): Runtime | { problem: string } {
	if (flag !== undefined)
		return isOneOf(RUNTIMES, flag)
			? flag
			: { problem: `--runtime is ${RUNTIMES.join(" or ")}, not "${flag}".` };
	if (installed("claude")) return "claude-code";
	if (installed("opencode")) return "opencode";
	return "claude-code";
}

const quote = (path: string) => (/\s/.test(path) ? `"${path}"` : path);

/** Whether the `openfabriq` command on the PATH is this CLI, as after a global install. */
export function onPath(cli: string, path = process.env.PATH ?? ""): boolean {
	const real = (file: string) => {
		try {
			return realpathSync(file);
		} catch {
			return undefined;
		}
	};
	const target = real(cli);
	return path
		.split(delimiter)
		.some((dir) => dir && target && real(join(dir, "openfabriq")) === target);
}

/**
 * With --example, copy it; otherwise open the agent on the setup skill: Claude Code with the
 * openfabriq plugin, or OpenCode with the plugin's MCP server added to the person's own settings.
 */
export function chooseInit(options: {
	example?: string | undefined;
	interactive: boolean;
	/** The agent of the conversation, Claude Code when absent. */
	runtime?: Runtime;
	cli: string;
	plugin: string;
	examples: string;
	/** `openfabriq` on the PATH is this CLI: the skill tells the person that command, not `node <path>`. */
	onPath?: boolean;
	/** Run through npx, which puts openfabriq on the PATH only while it runs: the skill tells npx. */
	npx?: boolean;
}): InitChoice {
	const command = options.npx
		? "npx openfabriq@latest"
		: options.onPath
			? "openfabriq"
			: `node ${quote(options.cli)}`;
	if (options.example) return { mode: "example", example: options.example };
	if (!options.interactive)
		return { mode: "unavailable", output: WITHOUT_AGENT };
	if (options.runtime === "opencode") {
		const skill = join(options.plugin, "skills", "setup");
		// The person's own OpenCode, its settings and login, with openfabriq's tools added.
		const mcp =
			options.onPath || options.npx
				? ["openfabriq", "mcp"]
				: ["node", options.cli, "mcp"];
		return {
			mode: "opencode",
			args: [
				"--prompt",
				`Set up openfabriq in this repository. You run in OpenCode. Follow the skill in ${quote(join(skill, "SKILL.md"))}, and read ${quote(join(skill, "reference.md"))} before writing any file. The openfabriq command is \`${command}\`. The examples are in ${quote(options.examples)}.`,
			],
			env: {
				OPENCODE_CONFIG_CONTENT: JSON.stringify({
					mcp: { openfabriq: { type: "local", command: mcp } },
					// The skill and the examples sit outside the repository: read without asking.
					permission: {
						external_directory: {
							[join(options.plugin, "**")]: "allow",
							[join(options.examples, "**")]: "allow",
						},
					},
				}),
			},
		};
	}
	return {
		mode: "claude",
		args: [
			"--plugin-dir",
			options.plugin,
			`/openfabriq:setup The openfabriq command is \`${command}\`. The examples are in ${options.examples}.`,
		],
	};
}

interface Detected {
	repository?: string;
	login?: string;
}

/** An example's name without its number: "sdlc" for "02-sdlc". */
const topic = (name: string) => name.replace(/^\d+-/, "");

/**
 * `Did you mean "02-sdlc"?` when the name is close, the full list otherwise. Names are
 * compared without their number first, so "sdlc" finds "02-sdlc", then as typed.
 */
function unknownExample(example: string, names: readonly string[]): string {
	const sentence = `Unknown example "${example}".`;
	const byTopic = suggested(sentence, topic(example), names.map(topic));
	const close = names.find(
		(name) => byTopic === `${sentence} Did you mean "${topic(name)}"?`,
	);
	return close
		? `${sentence} Did you mean "${close}"?`
		: suggested(sentence, example, names);
}

/** Copies an example into ./openfabriq, with the repository and maintainer filled in when known. */
export function init(
	dir: string,
	example: string,
	detected: Detected,
	examples = PATHS.examples,
): CommandResult {
	const names = readdirSync(examples)
		.filter((n) => existsSync(join(examples, n, "openfabriq")))
		.sort();
	if (!names.includes(example))
		return { code: 1, output: unknownExample(example, names) };
	const target = join(dir, "openfabriq");
	if (existsSync(target))
		return { code: 1, output: `${target} already exists. Nothing was copied.` };
	cpSync(join(examples, example, "openfabriq"), target, { recursive: true });
	const factoryFile = join(target, "factory.yaml");
	let factory = readFileSync(factoryFile, "utf8");
	// The value only: the example's comment on the line stays.
	if (detected.repository)
		factory = factory.replace(
			/^repository: [^\s#]+/m,
			`repository: ${detected.repository}`,
		);
	if (detected.login)
		factory = factory.replace(
			/^maintainers: \[[^\]]*\]/m,
			`maintainers: [${detected.login}]`,
		);
	writeFileSync(factoryFile, factory);
	const todo = [
		...(detected.repository
			? []
			: ["set repository in openfabriq/factory.yaml"]),
		...(detected.login ? [] : ["set maintainers in openfabriq/factory.yaml"]),
	];
	return {
		code: 0,
		output: [
			`Created openfabriq/ from ${example}.`,
			...todo.map((t) => `! ${t}`),
			"Next: commit openfabriq/, then openfabriq start here: it shows the plan and applies it once you type yes.",
		].join("\n"),
	};
}

/** Hands the terminal to the agent until the user leaves the conversation. */
function openAgent(
	command: string,
	args: string[],
	cwd: string,
	env: Record<string, string> = {},
): Promise<CommandResult> {
	mkdirSync(cwd, { recursive: true });
	return new Promise((resolve) => {
		spawn(command, args, {
			cwd,
			stdio: "inherit",
			env: { ...process.env, ...env },
		})
			.on("error", (error: NodeJS.ErrnoException) =>
				resolve({
					code: 1,
					output: error.code === "ENOENT" ? WITHOUT_AGENT : error.message,
				}),
			)
			.on("exit", (code) => resolve({ code: code ?? 1, output: "" }));
	});
}

/** openfabriq init: opens Claude Code or OpenCode, or copies an example with what gh knows filled in. */
export async function initCommand(
	dir: string,
	example: string | undefined,
	runtimeFlag?: string,
): Promise<CommandResult> {
	const runtime = initRuntime(runtimeFlag);
	if (typeof runtime === "object") return { code: 1, output: runtime.problem };
	const choice = chooseInit({
		example,
		interactive: canAsk,
		runtime,
		...PATHS,
		onPath: onPath(PATHS.cli),
		npx: process.env.npm_command === "exec",
	});
	if (choice.mode === "unavailable") return { code: 1, output: choice.output };
	if (choice.mode === "claude") return openAgent("claude", choice.args, dir);
	if (choice.mode === "opencode")
		return openAgent("opencode", choice.args, dir, choice.env);
	const detect = (args: string[]) =>
		exec("gh", args).then(
			(out) => out.trim() || undefined,
			() => undefined,
		);
	const [repository, login] = await Promise.all([
		detect([
			"repo",
			"view",
			"--json",
			"nameWithOwner",
			"--jq",
			".nameWithOwner",
		]),
		detect(["api", "user", "--jq", ".login"]),
	]);
	return init(dir, choice.example, {
		...(repository ? { repository } : {}),
		...(login ? { login } : {}),
	});
}
