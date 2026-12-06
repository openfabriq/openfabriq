import { sentenceList, suggested } from "../words.js";
import { MODEL_CATALOG } from "./model-catalog.js";
import type { Factory } from "./types.js";

// `model` names a model alone (sonnet, claude-sonnet-5-5), which Claude Code runs, or a provider and
// one of its models (openai-codex/gpt-6-luna), which Pi runs. Claude Code is never written as a provider.

/** The provider name Claude Code would have, which `model` refuses: its models are written alone. */
const CLAUDE_CODE_PREFIX = "claude-code";

/** The most models of a provider an error lists in full. */
const LISTED_IN_FULL = 12;

/** The model of an agent and of factory.yaml that set none: Claude Code's. */
export const DEFAULT_MODEL = "sonnet";

/** The provider and the model of `<provider>/<model>`; undefined for a model written alone. */
export function modelProvider(
	model: string,
): { provider: string; id: string } | undefined {
	const slash = model.indexOf("/");
	return slash === -1
		? undefined
		: { provider: model.slice(0, slash), id: model.slice(slash + 1) };
}

/** Whether a model names a provider: Pi runs it. */
export const namesProvider = (model: string) =>
	modelProvider(model) !== undefined;

/** What is wrong with a model's name, or undefined: a provider must be known, and the model in its catalog. */
export function modelProblem(model: string): string | undefined {
	const named = modelProvider(model);
	if (!named) return undefined;
	const { provider, id } = named;
	if (provider === CLAUDE_CODE_PREFIX)
		return `model: ${model}: Claude Code's models are written without a provider, like ${id || "claude-sonnet-5-5"} or sonnet`;
	const ids = MODEL_CATALOG[provider];
	if (!ids)
		return suggested(
			`model: unknown provider "${provider}" in ${model}.`,
			provider,
			Object.keys(MODEL_CATALOG),
		);
	if (ids.includes(id)) return undefined;
	// A long catalog listed in full would drown the sentence: only a close name is worth it then.
	return suggested(
		`model: ${provider} has no model "${id}".`,
		id,
		ids,
		ids.length <= LISTED_IN_FULL,
	);
}

/**
 * What an agent whose model names a provider asks that Pi cannot offer yet: skills, the factory's MCP
 * servers, and a web tool. None for a model written alone, or one already refused.
 */
export function providerModelProblems(
	model: string,
	agent: { skills: string[]; mcp: boolean; web: boolean },
): string[] {
	if (!namesProvider(model) || modelProblem(model)) return [];
	const instead = "or give the agent a model without a provider, like sonnet";
	const lacks: [boolean, string][] = [
		[
			agent.web,
			`tools: its model, ${model}, runs through Pi, which has no web tool yet. Remove web, ${instead}`,
		],
		[
			agent.skills.length > 0,
			`skills: this agent has ${sentenceList(agent.skills)}, and its model, ${model}, runs through Pi, which cannot open skills yet. Move the skills away, ${instead}`,
		],
		[
			agent.mcp,
			`mcp: its model, ${model}, runs through Pi, which cannot reach the factory's MCP servers yet. Remove mcp, ${instead}`,
		],
	];
	return lacks.filter(([lacking]) => lacking).map(([, problem]) => problem);
}

const ENGINE_AGENTS = {
	wiki: "the wiki's agent",
	learning: "learning's agent",
};

/** factory.yaml's model: the engine's own agents take it, and they have skills. */
export function factoryModelProblems(
	model: string,
	engineAgents: { wiki: boolean; learning: boolean },
): string[] {
	const problem = modelProblem(model);
	if (problem) return [problem];
	if (!namesProvider(model)) return [];
	const keys = (["wiki", "learning"] as const).filter((k) => engineAgents[k]);
	if (!keys.length) return [];
	const names = keys.map((k) => ENGINE_AGENTS[k]);
	const plural = keys.length > 1;
	return [
		`model: ${model} runs through Pi, and ${sentenceList(names)}, which ${plural ? "take" : "takes"} factory.yaml's model, ${plural ? "use" : "uses"} skills Pi cannot open yet. Keep a model without a provider here and set ${model} in the agents that use it, or remove ${sentenceList(keys)} from factory.yaml`,
	];
}

/** Where a model that names no provider runs. */
export const CLAUDE_CODE = "Claude Code";

/**
 * What runs on each provider the factory reaches, Claude Code included: the studio's chat first, on
 * factory.yaml's model, then the agents, on their own model or that one.
 */
export function modelUsers(factory: Factory): Record<string, string[]> {
	const on = (model: string) => modelProvider(model)?.provider ?? CLAUDE_CODE;
	const users: Record<string, string[]> = { [on(factory.model)]: ["the chat"] };
	for (const agent of Object.values(factory.agents).sort((x, y) =>
		x.name.localeCompare(y.name),
	)) {
		const provider = on(agent.model ?? factory.model);
		users[provider] = [...(users[provider] ?? []), agent.name];
	}
	return users;
}
