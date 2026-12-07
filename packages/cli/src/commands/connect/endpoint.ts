import { sentenceList } from "@openfabriq/core";
import {
	errorText,
	PROVIDERS,
	readSecrets,
	secretsPath,
	writeSecrets,
} from "@openfabriq/runner";
import type { CommandResult } from "../../result.js";
import { type ConnectDeps, isSafeUrl } from "./shared.js";

// openfabriq connect endpoint <name> --url <base URL>: an OpenAI-compatible server (vLLM, Ollama,
// a gateway) for the agents that run on opencode. The models it lists are named <name>/<model>.

const USAGE =
	"Usage: openfabriq connect endpoint <name> --url <base URL> [--remove], like openfabriq connect endpoint lab --url http://10.0.0.5:8000/v1";

export async function connectEndpoint(
	name: string | undefined,
	deps: ConnectDeps,
	options: { url?: string; remove?: boolean },
): Promise<CommandResult> {
	if (!name) return { code: 1, output: USAGE };
	const provider = PROVIDERS[name];
	if (provider)
		return {
			code: 1,
			output: `"${name}" is ${provider.name}'s own name: run "openfabriq connect provider ${name}", or give the endpoint another name.`,
		};
	if (!/^[a-z0-9][a-z0-9-]*$/.test(name))
		return {
			code: 1,
			output: `An endpoint's name is lowercase letters, digits and dashes, like lab: models are named lab/<model>.`,
		};
	const endpoints = readSecrets().endpoints ?? {};
	if (options.remove) {
		const { [name]: _, ...kept } = endpoints;
		writeSecrets("endpoints", kept);
		return { code: 0, output: `Endpoint ${name} removed.` };
	}
	if (!options.url || !URL.canParse(options.url))
		return { code: 1, output: USAGE };
	// The URL goes in OpenCode's settings, which the agent's shell reads: only the key is kept apart.
	const parsed = new URL(options.url);
	if (parsed.username || parsed.password || parsed.search || parsed.hash)
		return {
			code: 1,
			output:
				"The URL would carry a secret into the agents' reach: give the server's address alone, and its key when asked. Nothing was saved.",
		};
	const url = options.url.replace(/\/+$/, "");
	const key = (
		await deps.ask("API key (Enter if it needs none): ", { secret: true })
	).trim();
	if (key && !isSafeUrl(url))
		return {
			code: 1,
			output:
				"Over http the key would travel in clear: use https, or an endpoint that needs no key. Nothing was saved.",
		};
	let models: string[];
	try {
		const response = await (deps.fetch ?? fetch)(`${url}/models`, {
			headers: key ? { Authorization: `Bearer ${key}` } : {},
		});
		if (!response.ok)
			throw new Error(`${url}/models answered ${response.status}`);
		const body = (await response.json()) as { data?: { id?: unknown }[] };
		models = (body.data ?? []).flatMap((m) =>
			typeof m.id === "string" ? [m.id] : [],
		);
	} catch (error) {
		return {
			code: 1,
			output: `The endpoint does not answer (${errorText(error)}). Nothing was saved.`,
		};
	}
	if (!models.length)
		return {
			code: 1,
			output: `${url}/models lists no model. Nothing was saved.`,
		};
	writeSecrets("endpoints", {
		...endpoints,
		[name]: { url, ...(key ? { api_key: key } : {}), models },
	});
	const names = models.map((m) => `${name}/${m}`);
	return {
		code: 0,
		output: `Endpoint ${name} connected: agents with runtime: opencode can use ${sentenceList(names)}. Saved in ${secretsPath()}. Run "openfabriq connect endpoint ${name} --url ${url}" again when it serves other models.`,
	};
}
