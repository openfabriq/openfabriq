import { namesProvider } from "@openfabriq/core";
import { claudeAgent } from "./claude.js";
import type { AgentLauncher } from "./port.js";

// Pi and its providers load with the first run that needs them, not with every command of the CLI.
const piAgent: AgentLauncher = async (run) =>
	(await import("./pi.js")).piAgent(run);

/**
 * The engine's launcher: the agent engine its model names. A model written alone (sonnet) runs on
 * Claude Code, as it always has; one that names a provider (openai-codex/gpt-6-luna) runs on Pi.
 */
export const agentLauncher =
	(adapters = { claude: claudeAgent, pi: piAgent }): AgentLauncher =>
	(run) =>
		(namesProvider(run.model) ? adapters.pi : adapters.claude)(run);
