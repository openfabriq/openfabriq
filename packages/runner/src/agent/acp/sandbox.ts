import type { SandboxRuntimeConfig } from "@anthropic-ai/sandbox-runtime";
import { engineSecretPaths } from "../../state/secrets.js";
import {
	quote,
	sandboxProcess,
	sandboxReady,
} from "../../workspace/sandboxed-commands.js";
import type { AgentRun } from "../port.js";
import {
	agentSandbox,
	loopbackModelHost,
	machineSockets,
	otherRuns,
	otherSessions,
	sharedGit,
	sharedRefs,
} from "../sandbox.js";
import type { AcpCommand } from "./client.js";

// Only the loopback: the runtime talks to itself there. Private addresses then go through the
// sandbox's proxy, which reaches them when they are listed: in a Linux sandbox they have no route.
const DIRECT = "localhost,127.0.0.1,::1";

/**
 * An ACP agent's command, run in the sandbox `config` says: the runtime, its tools and its shell.
 * Rejects when the sandbox cannot start or cannot reach the model: an agent never goes on unsandboxed.
 */
export async function inSandbox(
	command: AcpCommand,
	config: SandboxRuntimeConfig,
	temp: string,
	modelHosts: string[],
): Promise<AcpCommand> {
	const unavailable = await sandboxReady();
	if (unavailable)
		throw new Error(`the agent's sandbox cannot start: ${unavailable}`);
	const loopback = loopbackModelHost(modelHosts);
	if (loopback) throw new Error(loopback);
	const [node = process.execPath, ...args] = sandboxProcess(
		config,
		[
			// The sandbox hands its own TMPDIR and NO_PROXY: the run's replace them. zsh writes its
			// here-documents under TMPPREFIX, /tmp/zsh unless set, where the sandbox refuses.
			`export TMPDIR=${quote(temp)} TMPPREFIX=${quote(`${temp}/zsh`)} NO_PROXY=${DIRECT} no_proxy=${DIRECT}`,
			`exec ${[command.command, ...command.args].map(quote).join(" ")}`,
		].join("\n"),
	);
	return { command: node, args, cwd: command.cwd, env: command.env };
}

/** A run's ACP agent in the sandbox of its whole process (agentSandbox). */
export function sandboxedAcp(
	command: AcpCommand,
	run: AgentRun,
	temp: string,
	modelHosts: string[],
): Promise<AcpCommand> {
	const git = sharedGit(run.cwd);
	const config = agentSandbox({
		cwd: run.cwd,
		temp,
		network: run.network,
		modelHosts,
		engineSecrets: engineSecretPaths(),
		hidden: [...otherRuns(run.cwd), ...otherSessions(run.cwd)],
		...(git ? { git } : {}),
		refs: sharedRefs(run.cwd),
		...(process.platform === "linux"
			? { sockets: machineSockets(run.cwd, temp) }
			: {}),
	});
	return inSandbox(command, config, temp, modelHosts);
}
