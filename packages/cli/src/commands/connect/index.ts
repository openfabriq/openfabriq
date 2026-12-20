import type { CommandResult } from "../../result.js";
import { connectClaudeGateway } from "./claude-gateway.js";
import { connectEndpoint } from "./endpoint.js";
import { connectGithub } from "./github.js";
import { connectLinear } from "./linear.js";
import { connectProvider } from "./provider.js";
import { connectRelay } from "./relay.js";
import { connectSentry } from "./sentry.js";
import type { RelayDeps } from "./shared.js";
import { connectSlack } from "./slack.js";
import { connectWebhook } from "./webhook.js";

// openfabriq connect slack | linear | sentry | relay | webhook: guides the setup, tests the tokens, and
// gives the relay what it needs; every service comes through it. One file per service.
// connect github is apart: the engine's own GitHub App, no relay. So are the model providers of the
// agents that run on opencode: connect provider and connect endpoint; and connect claude-gateway,
// the operator's gateway in front of Claude Code's model.

export async function connectCommand(
	service: string | undefined,
	deps: RelayDeps,
	options: {
		url?: string;
		remove?: boolean;
		name?: string;
		org?: string;
		workflows?: boolean;
		repository?: string;
	} = {},
): Promise<CommandResult> {
	if (service === "github")
		return connectGithub(deps, {
			...(options.org ? { org: options.org } : {}),
			...(options.workflows ? { workflows: true } : {}),
			...(options.url ? { url: options.url } : {}),
			...(options.name ? { action: options.name } : {}),
			...(options.repository ? { repository: options.repository } : {}),
		});
	if (service === "webhook") return connectWebhook(options.name, deps, options);
	if (service === "provider")
		return connectProvider(options.name, deps, {
			...(options.remove ? { remove: true } : {}),
		});
	if (service === "endpoint")
		return connectEndpoint(options.name, deps, {
			...(options.url ? { url: options.url } : {}),
			...(options.remove ? { remove: true } : {}),
		});
	if (service === "claude-gateway")
		return connectClaudeGateway(deps, {
			...(options.url ? { url: options.url } : {}),
			...(options.remove ? { remove: true } : {}),
		});
	if (service === "slack") return connectSlack(deps);
	if (service === "linear") return connectLinear(deps);
	if (service === "sentry") return connectSentry(deps);
	if (service === "relay") return connectRelay(deps, options);
	return {
		code: 1,
		output:
			"Usage: openfabriq connect github [--org name] [--workflows] [--url u] | github token <owner/repo> | github env | relay [--url <url>] | slack | linear | sentry | webhook <name> [--remove] | provider <id> [--remove] | endpoint <name> --url <base URL> [--remove] | claude-gateway --url <base URL> [--remove]",
	};
}
