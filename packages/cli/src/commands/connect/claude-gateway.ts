import {
	errorText,
	gatewayProblem,
	readSecrets,
	secretsPath,
	writeSecrets,
} from "@openfabriq/runner";
import type { CommandResult } from "../../result.js";
import type { ConnectDeps } from "./shared.js";

// openfabriq connect claude-gateway --url <base URL>: a gateway of the operator in front of Claude
// Code's model (LiteLLM, a proxy of the company): audit logs, budgets, routing. The agents on
// claude-code send their requests there. Only the operator sets it: never factory.yaml, never the
// repository. OPENFABRIQ_CLAUDE_GATEWAY_URL and OPENFABRIQ_CLAUDE_GATEWAY_KEY win over the file.

const USAGE =
	"Usage: openfabriq connect claude-gateway --url <base URL> [--remove], like openfabriq connect claude-gateway --url https://llm.example.com";

export async function connectClaudeGateway(
	deps: ConnectDeps,
	options: { url?: string; remove?: boolean },
): Promise<CommandResult> {
	if (options.remove) {
		writeSecrets("claude_gateway", undefined);
		return {
			code: 0,
			output: process.env.OPENFABRIQ_CLAUDE_GATEWAY_URL
				? `Claude gateway removed from ${secretsPath()}. OPENFABRIQ_CLAUDE_GATEWAY_URL still sets one: unset it too.`
				: "Claude gateway removed: agents on claude-code call Anthropic again.",
		};
	}
	if (!options.url) return { code: 1, output: USAGE };
	const url = options.url.replace(/\/+$/, "");
	const key = (
		await deps.ask(
			"The gateway's key (Enter to send the Claude login or API key instead): ",
			{ secret: true },
		)
	).trim();
	const gateway = { url, ...(key ? { api_key: key } : {}) };
	const problem = gatewayProblem(gateway);
	if (problem) return { code: 1, output: `${problem}. Nothing was saved.` };
	try {
		// Any answer will do: a gateway may route only Claude Code's requests.
		await (deps.fetch ?? fetch)(url);
	} catch (error) {
		return {
			code: 1,
			output: `The gateway does not answer (${errorText(error)}). Nothing was saved.`,
		};
	}
	writeSecrets("claude_gateway", gateway);
	const env = readSecrets().claude_gateway;
	return {
		code: 0,
		output: [
			`Claude gateway connected: agents on claude-code, the chat and the native automations send their requests to ${url}${key ? ", with its key" : ", with the Claude login or API key"}. Saved in ${secretsPath()}.`,
			...(env?.url !== url
				? [
						`OPENFABRIQ_CLAUDE_GATEWAY_URL is set to ${env?.url}: it wins over the file.`,
					]
				: []),
		].join("\n"),
	};
}
