#!/usr/bin/env node
import { unknownWord } from "@openfabriq/core";
import { errorText, exec, gh, localGit } from "@openfabriq/runner";
import { type CommandLine, readCommandLine, reportsHowItWent } from "./args.js";
import {
	type ApplyDeps,
	applyCommand,
	planCommand,
} from "./commands/apply/index.js";
import { connectCommand } from "./commands/connect/index.js";
import { deployCommand, githubRepository } from "./commands/deploy/coolify.js";
import { doctorCommand } from "./commands/doctor.js";
import { initCommand } from "./commands/init.js";
import { loginCommand, logoutCommand } from "./commands/login.js";
import { mcpCommand } from "./commands/mcp.js";
import { mcpSetupCommand } from "./commands/mcp-setup.js";
import {
	checkPrerequisites,
	commandNeedsClaude,
	ghLogin,
	runsOnClaudeCode,
} from "./commands/prerequisites.js";
import { runCommand } from "./commands/run.js";
import { secretCommand } from "./commands/secret.js";
import { skillCommand } from "./commands/skill.js";
import { startCommand } from "./commands/start/index.js";
import { statusCommand } from "./commands/status.js";
import { updateCommand } from "./commands/update.js";
import { checkFactoryFolder, validateCommand } from "./commands/validate.js";
import { nodeTooOld } from "./node-version.js";
import { packageVersion } from "./paths.js";
import { copyToClipboard, terminalAsk, terminalConfirm } from "./prompts.js";
import type { CommandResult } from "./result.js";
import { canAsk, header, outcome, paintUsage, print, styled } from "./ui.js";

const USAGE = `Usage: openfabriq <command> [folder]

Commands:
  init [folder] [--example name] [--runtime claude-code|opencode]
                           set up openfabriq/ in a conversation with Claude Code or OpenCode
                           (the one installed, Claude Code first), or copy an example
                           without AI (see examples/: 01-quickstart, 02-sdlc…)
  validate [folder]        check the openfabriq/ files
  doctor [folder]          say what this machine lacks to run the factory; installs nothing
  plan [folder]            show what apply would change, security first
  apply [folder] [--yes] [--project owner/repo]
                           apply the plan: labels on GitHub, then this machine runs the factory;
                           with --project, refuse a factory.yaml that names another repository
  start [folder] [--interval s] [--port n]
                           watch GitHub and run the applied factories every 60 s (Ctrl-C to stop),
                           and serve the studio on 127.0.0.1:4310 (or --port); in a repository,
                           first applies what changed, after a yes
  run <automation> [--issue n | --pr n] [--project owner/repo]
                           ask "start" to run an automation now (a manual run)
  run wiki                 generate or update the wiki now
  status                   runs in progress, waiting and recent
  mcp                      the factories, runs, numbers and board for an MCP client such as
                           Claude Code, OpenCode or Claude Desktop (stdio); maintainers can also
                           ask for runs and open requests; after "login", relays to the team's studio
  mcp setup                add "openfabriq mcp" to Claude Code and OpenCode, with their own commands
  login <studio>           connect this machine to your team's studio (its https address), with
                           GitHub or its password: "mcp" then relays to it; then, after a yes, "mcp setup"
  logout                   forget that access: "mcp" serves the projects applied here again
  connect github [--org name] [--workflows] [--url u]
                           create your team's GitHub App for the engine, instead of a person's
                           login or token: a token per repository; --workflows lets it push CI files;
                           --url, the studio's https address, for sign-in with GitHub
  connect github token <owner/repo>
                           print the app's token for one repository, valid for an hour
  connect github env       print the app's variables for a server's .env (redirect it:
                           openfabriq connect github env >> .env)
  connect relay [--url u]  deploy the relay on your Cloudflare account, or check one already
                           running at u (on Cloudflare or self-hosted): its token is asked
  connect slack|linear|sentry  connect a service through the relay: everything it sends waits
                           there, even while this machine sleeps
  connect webhook <name>   let the relay receive a webhook of factory.yaml; --remove to stop
  connect provider <id>    the key of a model provider for runtime: opencode (openai,
                           anthropic, mistral… as models.dev names them); --remove to stop
  connect endpoint <name> --url u
                           an OpenAI-compatible server (vLLM, Ollama) for runtime: opencode:
                           its models are <name>/<model>; --remove to stop
  connect claude-gateway --url u
                           a gateway of yours in front of Claude Code's model (audit logs,
                           budgets): runs on claude-code send their requests there; --remove to stop
  deploy coolify           run the engine on your Coolify, through its API: asks for Coolify's
                           address and token and a Claude credential, none for agents all
                           on OpenCode; uses the GitHub App of "connect github"
  skill add <owner/repo> [--skill name] [--agent name | --area name]
                           copy a public skill into openfabriq/, declare it in factory.yaml's
                           skills and pin its commit in imported-skills.json
  skill update [skill]     update the skills factory.yaml declares to their source's last commit
  skill remove <folder>    remove an imported skill and its declaration, like skills/code-review
  secret set <NAME> [--project owner/repo]
                           keep the value of a secret the factory declares, on this machine only
  update                   install the latest openfabriq, or say how when it came another way
  --help, -h               print this usage
  --version, -v            print the installed version

[folder] is a repository root or its openfabriq/ folder (default: current folder).`;

/** The commands of the usage, in its order, to suggest one for a mistyped command. */
const COMMANDS = [
	"init",
	"validate",
	"doctor",
	"plan",
	"apply",
	"start",
	"run",
	"status",
	"mcp",
	"login",
	"logout",
	"connect",
	"deploy",
	"skill",
	"secret",
	"update",
	"help",
];

async function main(line: CommandLine): Promise<CommandResult> {
	const { command, dir, positionals, values } = line;
	if (values.version)
		return {
			code: 0,
			output: `openfabriq ${packageVersion()}`,
		};
	// The mark and the name, where a command starts a conversation or a long run, and over the usage.
	if (
		styled &&
		["init", "start", "connect", "deploy", undefined].includes(command)
	)
		console.log(header(command && [command, positionals[1]].join(" ").trim()));
	// validate, doctor, status, connect and init --example work without Claude Code or GitHub.
	if (
		["plan", "apply", "start", "run"].includes(command ?? "") ||
		(command === "init" && !values.example)
	) {
		const missing = await checkPrerequisites({
			interactive: canAsk,
			confirm: terminalConfirm,
			ghLogin,
			claude: () => commandNeedsClaude(command ?? "", dir, values.runtime),
		});
		if (missing) return missing;
	}
	const deps: ApplyDeps = {
		github: gh,
		git: localGit,
		confirm: terminalConfirm,
		print,
	};
	switch (command) {
		case "init":
			return initCommand(dir, values.example, values.runtime);
		case "validate":
			return validateCommand(dir);
		case "doctor":
			return doctorCommand(dir);
		case "plan":
			return planCommand(dir, deps);
		case "apply":
			return applyCommand(dir, deps, values.yes, values.project);
		case "start":
			return startCommand(line, deps);
		case "status":
			return statusCommand();
		case "mcp":
			if (positionals[1] === "setup") return mcpSetupCommand();
			// A mistyped word would start the server, which waits on stdin without a word.
			if (positionals[1] !== undefined)
				return {
					code: 1,
					output: `"mcp" takes "setup" or nothing, not "${positionals[1]}".`,
				};
			return mcpCommand();
		case "login":
			return loginCommand(positionals[1], {
				print,
				...(canAsk ? { confirm: terminalConfirm } : {}),
			});
		case "logout":
			return logoutCommand();
		case "update":
			return updateCommand();
		case "run":
			return runCommand(line);
		case "connect":
			return connectCommand(
				positionals[1],
				{
					ask: terminalAsk,
					print,
					copy: copyToClipboard,
				},
				{
					...(values.url ? { url: values.url } : {}),
					remove: values.remove,
					...(positionals[2] ? { name: positionals[2] } : {}),
					...(positionals[3] ? { repository: positionals[3] } : {}),
					...(values.org ? { org: values.org } : {}),
					workflows: values.workflows,
				},
			);
		case "deploy":
			return deployCommand(positionals[1], {
				ask: terminalAsk,
				print,
				confirm: terminalConfirm,
				repository: async () =>
					githubRepository(
						// "deploy coolify" takes no folder: the repository is the current one.
						await exec("git", ["remote", "get-url", "origin"]),
					),
				claudeNeeded: () => {
					const checked = checkFactoryFolder(dir);
					return checked.ok && runsOnClaudeCode(checked.factory);
				},
			});
		case "skill":
			// The current folder's factory, like deploy: the positionals are the skill's.
			return skillCommand(
				{
					action: positionals[1],
					target: positionals[2],
					name: values.skill,
					extra: positionals[3],
					agent: values.agent,
					area: values.area,
				},
				".",
				exec,
				canAsk ? terminalConfirm : undefined,
			);
		case "secret":
			return secretCommand(
				{
					action: positionals[1],
					name: positionals[2],
					extra: positionals.slice(3),
					...(values.project ? { project: values.project } : {}),
				},
				{ ask: terminalAsk, env: process.env },
			);
		default:
			return command
				? {
						code: 1,
						output: `${unknownWord("command", command, COMMANDS)}\n\n${USAGE}`,
					}
				: { code: 0, output: USAGE };
	}
}

(async () => {
	const line = readCommandLine(process.argv.slice(2));
	const tooOld = nodeTooOld(process.versions.node);
	if (tooOld)
		return { command: line.command, result: { code: 1, output: tooOld } };
	return { command: line.command, result: await main(line) };
})().then(
	({ command, result }) => {
		console.log(
			!styled
				? result.output
				: result.output === USAGE
					? paintUsage(USAGE)
					: result.output.endsWith(`\n\n${USAGE}`)
						? // An unknown command: its line led by ✗, then the usage as without a command.
							`${outcome({ ...result, output: result.output.slice(0, -USAGE.length).trim() }, true)}\n\n${paintUsage(USAGE)}`
						: outcome(result, reportsHowItWent(command)),
		);
		process.exitCode = result.code;
	},
	(error: unknown) => {
		const message = `openfabriq: ${errorText(error)}`;
		console.error(
			styled ? outcome({ code: 1, output: message }, true) : message,
		);
		process.exitCode = 1;
	},
);
