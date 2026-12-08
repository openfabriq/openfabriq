import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Factory, runtimePlaces } from "@openfabriq/core";
import {
	appCredentials,
	errorText,
	exec,
	home,
	listProjects,
	readAppliedFactory,
	readSecrets,
} from "@openfabriq/runner";
import type { CommandResult } from "../result.js";
import { initRuntime } from "./init.js";
import { checkFactoryFolder } from "./validate.js";

// What openfabriq needs on this machine, checked on first use until it is all there.

export const GH_LOGIN =
	"The GitHub CLI is not logged in to github.com: run gh auth login";
export const GIT_NO_NAME =
	'git has no name for your commits: run git config --global user.name "Your Name"';
export const GIT_NO_EMAIL =
	"git has no email for your commits: run git config --global user.email you@example.com";

/** Whether a factory runs work on Claude Code: one not read is counted as doing so. */
export const runsOnClaudeCode = (factory: Factory | undefined) =>
	!factory || runtimePlaces(factory).some((p) => p.runtime === "claude-code");

/**
 * Whether a command needs Claude Code: init when it drafts with it, not OpenCode; start runs the folder's factory and the
 * applied ones; the others run the factory of the folder.
 */
export function commandNeedsClaude(
	command: string,
	dir: string,
	runtimeFlag?: string,
): boolean {
	if (command === "init") return initRuntime(runtimeFlag) === "claude-code";
	const checked = checkFactoryFolder(dir);
	if (command === "start")
		// start applies the folder's factory first: on a new machine, the only one it runs.
		return (
			(checked.ok && runsOnClaudeCode(checked.factory)) ||
			listProjects().some((p) =>
				runsOnClaudeCode(readAppliedFactory(p.repository)),
			)
		);
	return runsOnClaudeCode(checked.ok ? checked.factory : undefined);
}

/**
 * Each missing piece, with the exact command that fixes it. As a GitHub App, gh needs no login and
 * git no user: the engine gives gh each repository's token, and commits as the app. `withClaude`
 * false: no work runs on Claude Code, which is not checked.
 */
export async function missingPrerequisites(
	run = exec,
	app = appCredentials() !== undefined,
	withClaude = true,
	// The gateway's key stands for the Claude login: Claude Code need only be installed.
	gatewayKey = readSecrets().claude_gateway?.api_key !== undefined,
): Promise<string[]> {
	const outcome = (command: string, args: string[]) =>
		run(command, args).then(
			() => "ok" as const,
			(error: unknown) =>
				errorText(error).includes("ENOENT")
					? ("not installed" as const)
					: ("failed" as const),
		);
	// Each exits 1 when logged out or unset.
	const [claude, gh, name, email] = await Promise.all([
		withClaude
			? outcome("claude", gatewayKey ? ["--version"] : ["auth", "status"])
			: ("ok" as const),
		outcome(
			"gh",
			app ? ["--version"] : ["auth", "status", "--hostname", "github.com"],
		),
		outcome("git", ["config", "--get", "user.name"]),
		outcome("git", ["config", "--get", "user.email"]),
	]);
	return [
		claude === "not installed" &&
			"Claude Code is not installed: see https://claude.com/claude-code, then run claude auth login",
		claude === "failed" &&
			"Claude Code is not logged in: run claude auth login (or set ANTHROPIC_API_KEY on a server)",
		gh === "not installed" &&
			"The GitHub CLI is not installed: brew install gh (or see https://cli.github.com), then run gh auth login",
		gh === "failed" && GH_LOGIN,
		name === "not installed" && "git is not installed: see https://git-scm.com",
		name === "failed" && !app && GIT_NO_NAME,
		email === "failed" && !app && GIT_NO_EMAIL,
	].filter((line) => typeof line === "string");
}

interface PrerequisiteDeps {
	run?: typeof exec;
	interactive: boolean;
	confirm: (question: string) => Promise<boolean>;
	ghLogin: () => Promise<void>;
	/** Whether the command's work runs on Claude Code: true unless the factories say otherwise. Asked only when the check runs. */
	claude?: () => boolean;
}

/**
 * On first use, says what is missing and offers gh auth login; once all is there, it is not checked
 * again. Passed without Claude Code, its mark lets a later command on Claude Code check again.
 */
export async function checkPrerequisites(
	deps: PrerequisiteDeps,
): Promise<CommandResult | undefined> {
	const checked = join(home(), "prerequisites-checked");
	if (existsSync(checked)) return undefined;
	const claude = deps.claude?.() ?? true;
	const withoutClaude = `${checked}-without-claude`;
	if (!claude && existsSync(withoutClaude)) return undefined;
	const missingNow = () => missingPrerequisites(deps.run, undefined, claude);
	let missing = await missingNow();
	if (
		missing.includes(GH_LOGIN) &&
		deps.interactive &&
		(await deps.confirm(`${GH_LOGIN}. Run it now?`))
	) {
		await deps.ghLogin();
		missing = await missingNow();
	}
	if (missing.length > 0)
		return {
			code: 1,
			output: [
				"openfabriq needs a few things on this machine first:",
				...missing.map((line) => `- ${line}`),
				"Then run the same command again.",
			].join("\n"),
		};
	mkdirSync(home(), { recursive: true });
	writeFileSync(
		claude ? checked : withoutClaude,
		`${new Date().toISOString()}\n`,
	);
	return undefined;
}

/** gh's own login, in this terminal. */
export const ghLogin = () =>
	new Promise<void>((resolve) => {
		spawn("gh", ["auth", "login"], { stdio: "inherit" })
			.on("exit", () => resolve())
			.on("error", () => resolve());
	});
