import {
	errorText,
	MORE_THAN_A_KEY,
	PROVIDERS,
	providerKeyVariable,
	readSecrets,
	secretsPath,
	writeSecrets,
} from "@openfabriq/runner";
import type { CommandResult } from "../../result.js";
import type { ConnectDeps } from "./shared.js";

// openfabriq connect provider <id>: a model provider OpenCode knows (openai, anthropic, mistral…),
// for the agents that run on opencode. Tests the key where the provider says so, and keeps it on
// this machine. No agent reads it: OpenCode gets it in settings the engine rewrites without it once
// the session has started.

const USAGE =
	"Usage: openfabriq connect provider <id> [--remove], like openfabriq connect provider openai: the id is the provider's in models.dev, as models name it (openai/gpt-4.1)";

export async function connectProvider(
	id: string | undefined,
	deps: ConnectDeps,
	options: { remove?: boolean } = {},
): Promise<CommandResult> {
	if (!id) return { code: 1, output: USAGE };
	const provider = PROVIDERS[id];
	if (!provider) {
		const more = MORE_THAN_A_KEY[id];
		return {
			code: 1,
			output: more
				? `${more} takes more than a key: the engine does not connect it yet. Connect its OpenAI-compatible endpoint, if it has one: openfabriq connect endpoint ${id} --url <its base URL>`
				: `"${id}" is not a provider OpenCode calls with a key; models.dev lists them. For another OpenAI-compatible server: openfabriq connect endpoint ${id} --url <its base URL>`,
		};
	}
	// The file alone: a key of the environment stays there, never copied to the file.
	const providers = readSecrets({}).providers ?? {};
	if (options.remove) {
		const { [id]: _, ...kept } = providers;
		writeSecrets("providers", kept);
		const variable = providerKeyVariable(id);
		return {
			code: 0,
			output: process.env[variable]
				? `${provider.name} removed from ${secretsPath()}. ${variable} still gives its key: unset it too.`
				: `${provider.name} removed.`,
		};
	}
	deps.print(
		`${provider.name}: the agents with runtime: opencode and a model ${id}/<model> call it with this key. It stays on this machine, but an agent on OpenCode can reach it: give the factory a key of its own, with a spending limit.\n`,
	);
	const key = (await deps.ask("API key: ", { secret: true })).trim();
	if (!key) return { code: 1, output: "A key is needed. Nothing was saved." };
	let untested = "";
	if (provider.check) {
		try {
			const response = await (deps.fetch ?? fetch)(provider.check, {
				headers: { Authorization: `Bearer ${key}` },
			});
			if (response.status === 401 || response.status === 403)
				return {
					code: 1,
					output: `The key does not work (${provider.name} answered ${response.status}). Nothing was saved.`,
				};
			// Another answer says nothing of the key: a provider without a list of its models.
			if (!response.ok)
				untested = ` The key could not be tested (${provider.check} answered ${response.status}): the first run will tell.`;
		} catch (error) {
			return {
				code: 1,
				output: `${provider.name} could not be reached (${errorText(error)}). Nothing was saved.`,
			};
		}
	} else
		untested = " The key could not be tested here: the first run will tell.";
	writeSecrets("providers", { ...providers, [id]: { api_key: key } });
	// Each run reads the connections when it starts: no restart.
	return {
		code: 0,
		output: `${provider.name} connected. Key saved in ${secretsPath()}. Agents with runtime: opencode can use its models, like ${id}/<model>.${untested}`,
	};
}
