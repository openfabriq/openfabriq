import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { readSecrets } from "../../state/secrets.js";
import { acpAgent } from "../acp/run.js";
import type { AgentRuntime } from "../port.js";
import { MISTRAL_CATALOG } from "./catalog.js";
import {
	type Connections,
	modelProvider,
	openCodeConfig,
	openCodeEnv,
	openCodeFolder,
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
				const env = openCodeEnv(run.env, temp);
				for (const key of [
					"HOME",
					"XDG_CONFIG_HOME",
					"XDG_DATA_HOME",
					"XDG_STATE_HOME",
					"XDG_CACHE_HOME",
					"OPENCODE_CONFIG_DIR",
				])
					mkdirSync(env[key] as string, { recursive: true });
				// OpenCode's skill tool needs ripgrep, which it would download from GitHub: the machine's.
				const rg = onPath("rg", run.env.PATH);
				if (rg) {
					const bin = join(env.XDG_CACHE_HOME as string, "opencode", "bin");
					mkdirSync(bin, { recursive: true });
					symlinkSync(rg, join(bin, "rg"));
				}
				const instructions = join(temp, "instructions.md");
				writeFileSync(instructions, run.instructions);
				writeFileSync(
					join(openCodeFolder(temp), "models.json"),
					JSON.stringify({ mistral: MISTRAL_CATALOG }),
				);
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
