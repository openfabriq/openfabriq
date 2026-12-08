import {
	constants,
	copyFileSync,
	existsSync,
	mkdirSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { acpChat } from "../../chat/acp.js";
import type { ChatRuntime } from "../../chat/chat.js";
import { readSecrets } from "../../state/secrets.js";
import { acpAgent } from "../acp/run.js";
import type { AcpStart } from "../acp/session.js";
import { credentialFreeEnv, ENGINE_AUTHOR } from "../env.js";
import type { AgentRuntime } from "../port.js";
import {
	type Connections,
	conventionsFile,
	modelProvider,
	openCodeConfig,
	openCodeEnv,
	repoSkillsFolder,
	withoutKeys,
} from "./config.js";

/** The OpenCode the profile was measured on: doctor says when another one is installed. */
export const OPENCODE_VERSION = "1.19.6";

/** The first `name` on the PATH, or undefined. */
const onPath = (name: string, path = process.env.PATH ?? "") =>
	path
		.split(delimiter)
		.map((dir) => join(dir, name))
		.find((file) => existsSync(file));

/**
 * The ripgrep OpenCode downloaded when it ran outside the engine: in its cache, or in its data
 * folder for versions before 1.19. A run cannot download it: its folders are the run's, and the
 * sandbox keeps GitHub off its network.
 */
export function openCodeRipgrep(
	cache = process.env.XDG_CACHE_HOME || join(homedir(), ".cache"),
	data = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
) {
	return [cache, data]
		.map((folder) => join(folder, "opencode", "bin", "rg"))
		.find((rg) => existsSync(rg));
}

/** Makes the folders of OpenCode's environment, and gives it the machine's ripgrep. */
function openCodeHome(env: Record<string, string>) {
	for (const key of [
		"HOME",
		"XDG_CONFIG_HOME",
		"XDG_DATA_HOME",
		"XDG_STATE_HOME",
		"XDG_CACHE_HOME",
		"OPENCODE_CONFIG_DIR",
	])
		mkdirSync(env[key] as string, { recursive: true });
	// Its skill, grep and glob tools need ripgrep, which it would download from GitHub: the machine's.
	// A copy, not a link: OpenCode's data folder, where an old version put it, is hidden from the run.
	const rg = onPath("rg", env.PATH) ?? openCodeRipgrep();
	const bin = join(env.XDG_CACHE_HOME as string, "opencode", "bin");
	if (rg && !existsSync(join(bin, "rg"))) {
		mkdirSync(bin, { recursive: true });
		copyFileSync(rg, join(bin, "rg"), constants.COPYFILE_FICLONE);
	}
}

/** What the runtime and the chat both take: OpenCode's command, the operator's connections. */
interface OpenCodeOptions {
	binary?: string;
	connections?: () => Connections;
	sandbox?: boolean;
}

/**
 * The start of OpenCode for one run or chat turn: its settings, with the provider's key, written in
 * `env`'s folders, then the key removed from them once the session has read them.
 */
function openCodeStart(
	connections: Connections,
	binary: string,
	{
		model,
		instructions: text,
		env,
		temp,
		cwd,
		...access
	}: {
		model: string;
		instructions: string;
		env: Record<string, string>;
		temp: string;
		cwd: string;
	} & Pick<
		Parameters<typeof openCodeConfig>[0],
		"tools" | "network" | "skills" | "readable"
	>,
): AcpStart {
	const found = modelProvider(model, connections);
	if ("problem" in found) throw new Error(found.problem);
	openCodeHome(env);
	const instructions = join(temp, "instructions.md");
	writeFileSync(instructions, text);
	const config = openCodeConfig({
		model,
		provider: found.provider,
		providerId: found.id,
		instructions,
		conventions: conventionsFile(cwd),
		repoSkills: repoSkillsFolder(cwd),
		...access,
	});
	const file = env.OPENCODE_CONFIG as string;
	writeFileSync(file, JSON.stringify(config, null, 2));
	return {
		command: binary,
		args: ["acp", "--cwd", cwd],
		cwd,
		env,
		modelHosts: found.hosts,
		instructionsGiven: true,
		priced: found.priced,
		afterSession: () =>
			writeFileSync(file, JSON.stringify(withoutKeys(config), null, 2)),
	};
}

/**
 * The opencode runtime: OpenCode over ACP, in the sandbox of its whole process. Each run gets its
 * settings, generated in the run's temp folder from the agent and the providers the operator
 * connected, read when the run starts. `binary` is OpenCode's command, on the PATH by default.
 */
export function opencode({
	binary = "opencode",
	connections = (): Connections => readSecrets(),
	sandbox = true,
}: OpenCodeOptions = {}): AgentRuntime {
	return {
		id: "opencode",
		launch: acpAgent(
			(run, temp) =>
				openCodeStart(connections(), binary, {
					model: run.model,
					instructions: run.instructions,
					env: openCodeEnv(run.env, temp),
					temp,
					cwd: run.cwd,
					tools: run.tools,
					network: run.network,
					...(run.skills ? { skills: run.skills } : {}),
				}),
			{ sandbox },
		),
	};
}

/**
 * The chat on OpenCode: read only (its read tools, the chat's tools through the bridge, no edit, no
 * shell, no web), in the project's clone, with its applied factory and runs open to read. Its
 * conversations stay in `state`, the runtime's chat folder of the project, between turns.
 */
export function opencodeChat({
	binary = "opencode",
	connections = (): Connections => readSecrets(),
	sandbox = true,
}: OpenCodeOptions = {}): ChatRuntime {
	return acpChat(
		"opencode",
		(session, temp, state) =>
			openCodeStart(connections(), binary, {
				model: session.model,
				instructions: session.instructions,
				env: {
					...openCodeEnv(credentialFreeEnv(ENGINE_AUTHOR), temp),
					// Its database of conversations: the one folder kept between turns.
					XDG_DATA_HOME: state,
				},
				temp,
				cwd: join(session.dir, "repo"),
				tools: ["read"],
				network: [],
				readable: [join(session.dir, "factory"), join(session.dir, "runs")],
			}),
		{ sandbox },
	);
}
