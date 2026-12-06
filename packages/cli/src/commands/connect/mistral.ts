import { errorText, secretsPath, writeSecrets } from "@openfabriq/runner";
import type { CommandResult } from "../../result.js";
import type { ConnectDeps } from "./shared.js";

// openfabriq connect mistral: tests the key and keeps it on this machine, for the agents that run on
// opencode with a Mistral model. No agent reads it: OpenCode gets it in settings the engine
// rewrites without it once the session has started.

export async function connectMistral(
	deps: ConnectDeps,
): Promise<CommandResult> {
	deps.print(
		[
			"Mistral: the agents with runtime: opencode and a model mistral/<name> call Mistral with this key. It stays on this machine, where no agent reads it.",
			"",
			'1. In Mistral\'s console, https://console.mistral.ai, open "API Keys" and create a key named openfabriq.',
			"2. Copy it, and paste it below.",
			"",
		].join("\n"),
	);
	const key = (await deps.ask("API key: ", { secret: true })).trim();
	if (!key) return { code: 1, output: "A key is needed. Nothing was saved." };
	try {
		const response = await (deps.fetch ?? fetch)(
			"https://api.mistral.ai/v1/models",
			{ headers: { Authorization: `Bearer ${key}` } },
		);
		if (!response.ok) throw new Error(`Mistral answered ${response.status}`);
		writeSecrets("mistral", { api_key: key });
		// Each run reads the connections when it starts: no restart.
		return {
			code: 0,
			output: `Mistral connected. Key saved in ${secretsPath()}. Agents with runtime: opencode can use a model like mistral/mistral-large-latest.`,
		};
	} catch (error) {
		return {
			code: 1,
			output: `The key does not work (${errorText(error)}). Nothing was saved.`,
		};
	}
}
