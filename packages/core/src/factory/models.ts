import { suggested } from "../words.js";
import { MODEL_CATALOG } from "./model-catalog.js";

// `model` names Claude Code's model alone (sonnet, claude-sonnet-5-5), or a provider and one of its
// models, through Pi: openai-codex/gpt-6-luna. Claude Code is never written as a provider.

const CLAUDE_CODE = "claude-code";

/** The provider and the model of `<provider>/<model>`; undefined for a Claude Code model, which has none. */
export function modelProvider(
	model: string,
): { provider: string; id: string } | undefined {
	const slash = model.indexOf("/");
	return slash === -1
		? undefined
		: { provider: model.slice(0, slash), id: model.slice(slash + 1) };
}

/** Whether a model runs outside Claude Code: it names a provider. */
export const outsideClaudeCode = (model: string) =>
	modelProvider(model) !== undefined;

/** What is wrong with a model's name, or undefined: a provider must be known, and the model in its catalog. */
export function modelProblem(model: string): string | undefined {
	const named = modelProvider(model);
	if (!named) return undefined;
	const { provider, id } = named;
	if (provider === CLAUDE_CODE)
		return `model: ${model}: Claude Code needs no provider. Write the model alone, like ${id || "claude-sonnet-5-5"} or sonnet`;
	const providers = Object.keys(MODEL_CATALOG);
	const ids = MODEL_CATALOG[provider];
	if (!ids)
		return suggested(
			`model: unknown provider "${provider}" in ${model}.`,
			provider,
			providers,
		);
	if (ids.includes(id)) return undefined;
	const sentence = `model: ${provider} has no model "${id}".`;
	const text = suggested(sentence, id, ids);
	// A long catalog listed in full would drown the sentence: only a close name is worth it.
	return ids.length > 12 && !text.includes("Did you mean") ? sentence : text;
}

/**
 * What an agent with a model outside Claude Code asks that such a model cannot have yet: skills and
 * the factory's MCP servers. Undefined for a Claude Code model, or one already refused.
 */
export function outsideClaudeCodeProblems(
	model: string,
	agent: { skills: string[]; mcp: boolean },
): string[] {
	if (!outsideClaudeCode(model) || modelProblem(model)) return [];
	return [
		...(agent.skills.length
			? [
					`skills: this agent has ${agent.skills.join(", ")}, and its model, ${model}, is outside Claude Code: such a model cannot open skills yet. Move the skills away, or give the agent a Claude Code model, like sonnet`,
				]
			: []),
		...(agent.mcp
			? [
					`mcp: its model, ${model}, is outside Claude Code, and the factory's MCP servers are not offered to such a model yet. Remove mcp, or give the agent a Claude Code model, like sonnet`,
				]
			: []),
	];
}

/** factory.yaml's model: the engine's own agents take it, and they have skills. */
export function factoryModelProblems(
	model: string,
	engineAgents: { wiki: boolean; learning: boolean },
): string[] {
	const problem = modelProblem(model);
	if (problem) return [problem];
	if (!outsideClaudeCode(model)) return [];
	const keys = (["wiki", "learning"] as const).filter((k) => engineAgents[k]);
	if (!keys.length) return [];
	const names = keys.map((k) =>
		k === "wiki" ? "the wiki's agent" : "learning's agent",
	);
	const plural = keys.length > 1;
	return [
		`model: ${model} is outside Claude Code, and ${names.join(" and ")}, which ${plural ? "take" : "takes"} factory.yaml's model, ${plural ? "use" : "uses"} skills such a model cannot open yet. Keep a Claude Code model here and set ${model} in the agents that use it, or remove ${keys.join(" and ")} from factory.yaml`,
	];
}
