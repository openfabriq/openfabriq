import { randomBytes } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type Network, networkSites, type Tool } from "@openfabriq/core";
import { providerKey, type Secrets } from "../../state/secrets.js";
import { realPath, within } from "../guard.js";
import { BRIDGE_SERVER } from "../mcp-bridge/server.js";
import { OPENCODE_TOOLS } from "../tool-names.js";
import { MORE_THAN_A_KEY, PROVIDERS } from "./providers.js";

// What the engine gives OpenCode for a run, from pure data: the provider of the agent's model, the
// only settings OpenCode reads, and the environment that keeps it off the repository's settings and
// the machine's. Measured on OpenCode 1.19.6: with these, nothing of the home folder reaches the
// model or runs (~/.claude, plugins), and of the repository only its conventions file (CLAUDE.md,
// else AGENTS.md) and its skills do, as on Claude Code: never opencode.json nor .opencode/.

/** The model providers the operator connected ("openfabriq connect provider", "connect endpoint"). */
export type Connections = Pick<Secrets, "providers" | "endpoints">;

export interface ModelProvider {
	id: string;
	/** OpenCode's `provider` entry, the key in it. */
	provider: Record<string, unknown>;
	/** Where the model is served: the agent's sandbox reaches them. */
	hosts: string[];
	/** Whether OpenCode knows the model's price: an endpoint's are unknown, its cost is not measured. */
	priced: boolean;
}

/**
 * An endpoint says neither its model's context nor its output limit.
 * shortcut: fixed limits; ask them at "connect endpoint" when a model needs others.
 */
const ENDPOINT_LIMIT = { context: 128000, output: 16384 };

/**
 * The provider of `model` (provider/model) on this engine, or why it cannot be called. Whether the
 * provider serves the model, OpenCode says when the session starts: its catalog lists them.
 */
export function modelProvider(
	model: string,
	connections: Connections,
): ModelProvider | { problem: string } {
	const slash = model.indexOf("/");
	const id = model.slice(0, slash);
	const name = model.slice(slash + 1);
	const endpoint = connections.endpoints?.[id];
	if (endpoint) {
		if (!endpoint.models.includes(name))
			return {
				problem: `model ${model} is not a model of the endpoint ${id}, which serves: ${endpoint.models
					.map((m) => `${id}/${m}`)
					.join(
						", ",
					)}. Run "openfabriq connect endpoint ${id} --url ${endpoint.url}" again once it serves it`,
			};
		return {
			id,
			provider: {
				[id]: {
					npm: "@ai-sdk/openai-compatible",
					name: id,
					options: {
						baseURL: endpoint.url,
						// The SDK sends a key; a server without one ignores it.
						apiKey: endpoint.api_key ?? "none",
					},
					models: Object.fromEntries(
						endpoint.models.map((m) => [
							m,
							{ name: m, tool_call: true, limit: ENDPOINT_LIMIT },
						]),
					),
				},
			},
			hosts: [new URL(endpoint.url).hostname],
			priced: false,
		};
	}
	const known = PROVIDERS[id];
	if (known) {
		const key = providerKey(connections, id);
		if (!key)
			return {
				problem: `model ${model} needs ${known.name}, not connected on this engine: run "openfabriq connect provider ${id}"`,
			};
		return {
			id,
			provider: { [id]: { options: { apiKey: key } } },
			hosts: [known.host],
			priced: true,
		};
	}
	const more = MORE_THAN_A_KEY[id];
	if (more)
		return {
			problem: `model ${model} needs ${more}, which takes more than a key: the engine does not connect it yet. Connect its OpenAI-compatible endpoint, if it has one ("openfabriq connect endpoint ${id} --url <its base URL>")`,
		};
	return {
		problem: `model ${model} names provider "${id}", which OpenCode does not know: connect an OpenAI-compatible endpoint under that name ("openfabriq connect endpoint ${id} --url <its base URL>"), or name a provider of models.dev`,
	};
}

/**
 * The project's conventions, as an agent on Claude Code reads them: CLAUDE.md at the root of the
 * working folder, else AGENTS.md. The engine keeps OpenCode off the repository's settings, so it
 * names the file in the run's instructions.
 */
export function conventionsFile(
	cwd: string,
	exists: (path: string) => boolean = existsSync,
): string | undefined {
	return ["CLAUDE.md", "AGENTS.md"]
		.map((name) => join(cwd, name))
		.find((path) => exists(path));
}

/** The folders in a folder, none when it is missing. */
function subfolders(dir: string): string[] {
	try {
		return readdirSync(dir, { withFileTypes: true })
			.filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
			.map((entry) => entry.name);
	} catch {
		return [];
	}
}

/**
 * The repository's own skills, where Claude Code finds them for an agent: .claude/skills/<name>,
 * but for those the agent has of its own, and a link out of the repository: OpenCode would read
 * that folder. OpenCode loads every skill at once and keeps whichever of two same-named skills it
 * read last, so the agent's would not reliably win.
 */
export function repoSkillFolders(
	cwd: string,
	agentSkills?: string,
	list: (dir: string) => string[] = subfolders,
): string[] {
	const folder = join(cwd, ".claude", "skills");
	const own = new Set(agentSkills ? list(join(agentSkills, "skills")) : []);
	const root = realPath(cwd);
	return list(folder)
		.filter((name) => !own.has(name))
		.map((name) => join(folder, name))
		.filter((path) => within(realPath(path), root));
}

/**
 * OpenCode's tools that follow a link out of the project, past external_directory (measured on
 * 1.19.6: read, and grep given a linked folder): each call asks the engine, which answers by its paths.
 */
const ASKED = new Set(OPENCODE_TOOLS.read);

/**
 * The model calls of one turn, past which OpenCode makes the model answer in text: the turn then
 * ends, its cost is known, and usd_per_run is checked. Claude Code stops at usd_per_run itself.
 */
export const STEPS_PER_TURN = 200;

/** The settings OpenCode reads for a run, and no others. */
export function openCodeConfig(run: {
	model: string;
	provider: Record<string, unknown>;
	providerId: string;
	tools: Tool[];
	network: Network;
	/** The file of the agent's instructions, added to OpenCode's own prompt. */
	instructions: string;
	/** The project's conventions file, read before the agent's instructions. */
	conventions?: string | undefined;
	/** The folder of the agent's skills, skills/<name>/SKILL.md. */
	skills?: string;
	/** The repository's own skill folders, as an agent on Claude Code has them. */
	repoSkills?: string[];
	/** Folders besides the working one its file tools read: the chat's applied factory and runs. */
	readable?: string[];
}) {
	const allowed = run.tools.flatMap((tool) => OPENCODE_TOOLS[tool]);
	if (run.tools.includes("web") && networkSites(run.network) === "any")
		allowed.push("websearch");
	return {
		autoupdate: false,
		share: "disabled",
		snapshot: false,
		model: run.model,
		// The conversation's title: the same model, and no other provider.
		small_model: run.model,
		enabled_providers: [run.providerId],
		provider: run.provider,
		permission: {
			"*": "deny",
			...Object.fromEntries(
				allowed.map((p) => [p, ASKED.has(p) ? "ask" : "allow"]),
			),
			skill: "allow",
			// The engine's tools: the factory already chose which exist.
			[`${BRIDGE_SERVER}_*`]: "allow",
			external_directory: run.readable?.length
				? {
						"*": "deny",
						...Object.fromEntries(
							run.readable.map((dir) => [join(dir, "**"), "allow"]),
						),
					}
				: "deny",
		},
		instructions: [
			...(run.conventions ? [run.conventions] : []),
			run.instructions,
		],
		...(run.skills || run.repoSkills?.length
			? {
					skills: {
						paths: [
							...(run.repoSkills ?? []),
							...(run.skills ? [join(run.skills, "skills")] : []),
						],
					},
				}
			: {}),
		// OpenCode tells a turn's cost only when it ends: this bounds what one turn can spend.
		agent: { build: { steps: STEPS_PER_TURN } },
		lsp: false,
		formatter: false,
	};
}

/**
 * The settings without the providers' keys. OpenCode keeps what it read at the session's start;
 * rewritten so, the agent's shell, which reads the run's temp folder, never finds the key (measured).
 */
export function withoutKeys<T extends { provider?: Record<string, unknown> }>(
	config: T,
): T {
	return {
		...config,
		provider: Object.fromEntries(
			Object.entries(config.provider ?? {}).map(([id, entry]) => {
				const { options, ...rest } = entry as {
					options?: Record<string, unknown>;
				};
				const { apiKey: _, ...kept } = options ?? {};
				return [id, { ...rest, options: kept }];
			}),
		),
	};
}

/** Where OpenCode keeps its settings, in the run's temp folder. */
const openCodeFolder = (temp: string) => join(temp, "opencode");

/**
 * The agent's environment for OpenCode: every folder it reads or writes in the run's temp folder,
 * and off everything that would read the repository's settings or the machine's, update, or fetch.
 */
export function openCodeEnv(
	env: Record<string, string>,
	temp: string,
): Record<string, string> {
	const xdg = (name: string) => join(temp, "xdg", name);
	const folder = openCodeFolder(temp);
	return {
		...env,
		HOME: join(temp, "home"),
		XDG_CONFIG_HOME: xdg("config"),
		XDG_DATA_HOME: xdg("data"),
		XDG_STATE_HOME: xdg("state"),
		XDG_CACHE_HOME: xdg("cache"),
		OPENCODE_CONFIG: join(folder, "opencode.json"),
		OPENCODE_CONFIG_DIR: folder,
		// All of them, as measured: which one matters alone was not tried.
		OPENCODE_DISABLE_PROJECT_CONFIG: "1",
		OPENCODE_DISABLE_CLAUDE_CODE: "1",
		OPENCODE_DISABLE_CLAUDE_CODE_PROMPT: "1",
		OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: "1",
		OPENCODE_DISABLE_EXTERNAL_SKILLS: "1",
		OPENCODE_DISABLE_DEFAULT_PLUGINS: "1",
		OPENCODE_PURE: "1",
		OPENCODE_DISABLE_AUTOUPDATE: "1",
		OPENCODE_DISABLE_MODELS_FETCH: "1",
		OPENCODE_DISABLE_LSP_DOWNLOAD: "1",
		OPENCODE_EXPERIMENTAL_DISABLE_FILEWATCHER: "1",
		// Its server on the loopback answers with its settings, the key with them: a password of the
		// run, so no other run nor process of the machine reads them. Its own shell inherits it.
		OPENCODE_SERVER_PASSWORD: randomBytes(24).toString("hex"),
	};
}
