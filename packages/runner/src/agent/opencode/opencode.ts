import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { acpChat } from "../../chat/acp.js";
import type { ChatRuntime } from "../../chat/chat.js";
import { readSecrets } from "../../state/secrets.js";
import { acpAgent } from "../acp/run.js";
import { credentialFreeEnv } from "../env.js";
import type { AgentRuntime } from "../port.js";
import {
	type Connections,
	modelProvider,
	openCodeConfig,
	openCodeEnv,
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

/** Makes the folders of OpenCode's environment, and gives it the machine's ripgrep. */
function openCodeHome(env: Record<string, string>): Record<string, string> {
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
	const rg = onPath("rg", env.PATH);
	const bin = join(env.XDG_CACHE_HOME as string, "opencode", "bin");
	if (rg && !existsSync(join(bin, "rg"))) {
		mkdirSync(bin, { recursive: true });
		symlinkSync(rg, join(bin, "rg"));
	}
	return env;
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
}: {
	binary?: string;
	connections?: () => Connections;
	sandbox?: boolean;
} = {}): AgentRuntime {
	return {
		id: "opencode",
		launch: acpAgent(
			(run, temp) => {
				const found = modelProvider(run.model, connections());
				if ("problem" in found) throw new Error(found.problem);
				const env = openCodeHome(openCodeEnv(run.env, temp));
				const instructions = join(temp, "instructions.md");
				writeFileSync(instructions, run.instructions);
				const config = openCodeConfig({
					model: run.model,
					provider: found.provider,
					providerId: found.id,
					tools: run.tools,
					network: run.network,
					instructions,
					...(run.skills ? { skills: run.skills } : {}),
				});
				const file = env.OPENCODE_CONFIG as string;
				writeFileSync(file, JSON.stringify(config, null, 2));
				return {
					command: binary,
					args: ["acp", "--cwd", run.cwd],
					cwd: run.cwd,
					env,
					modelHosts: found.hosts,
					instructionsGiven: true,
					priced: found.priced,
					afterSession: () =>
						writeFileSync(file, JSON.stringify(withoutKeys(config), null, 2)),
				};
			},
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
}: {
	binary?: string;
	connections?: () => Connections;
	sandbox?: boolean;
} = {}): ChatRuntime {
	return acpChat(
		"opencode",
		// Reasoning streams when the model gives it; OpenCode suggests no next message.
		{ resume: true, reasoning: true, suggestions: false },
		(session, temp, state) => {
			const found = modelProvider(session.model, connections());
			if ("problem" in found) throw new Error(found.problem);
			const env = openCodeHome({
				...openCodeEnv(
					credentialFreeEnv({
						name: "openfabriq",
						email: "openfabriq@localhost",
					}),
					temp,
				),
				// Its database of conversations: the one folder kept between turns.
				XDG_DATA_HOME: state,
			});
			const instructions = join(temp, "instructions.md");
			writeFileSync(instructions, session.instructions);
			const config = openCodeConfig({
				model: session.model,
				provider: found.provider,
				providerId: found.id,
				tools: ["read"],
				network: [],
				instructions,
				readable: [join(session.dir, "factory"), join(session.dir, "runs")],
			});
			const file = env.OPENCODE_CONFIG as string;
			writeFileSync(file, JSON.stringify(config, null, 2));
			const cwd = join(session.dir, "repo");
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
		},
		{ sandbox },
	);
}
