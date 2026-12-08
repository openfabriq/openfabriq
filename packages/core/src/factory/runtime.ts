import { RUNTIMES, type Runtime } from "../vocabulary.js";
import { isOneOf, unknownWord } from "../words.js";

// What runs each agent, and with which model: the factory's runtime and model, an agent's own, and
// a reviewer's, which follows the agent it reviews.

/** A runtime and a model, as factory.yaml or an agent.md writes them. */
interface Settings {
	runtime?: string | undefined;
	model?: string | undefined;
}

/** Where a piece of the factory's work runs: the runtime, and the model it gets there. */
export interface Place {
	runtime: Runtime;
	model: string | undefined;
}

/** A factory's settings, agents and who starts or reviews them: what decides where each runs. */
type Staffed<A extends Settings & { name: string }> = Settings & {
	agents: Record<string, A>;
	automations: Record<string, { agent: string; reviewedBy?: string }>;
};

/** The model of a runtime when nothing names one: OpenCode has none, a provider must be chosen. */
const DEFAULT_MODEL: Partial<Record<Runtime, string>> = {
	"claude-code": "sonnet",
};

/**
 * Each reviewer that follows the agent it reviews onto another runtime than its own, with what it
 * runs on there: a reviewer without a runtime runs where the reviewed agent does.
 */
export function followingReviewers<A extends Settings & { name: string }>(
	factory: Staffed<A>,
) {
	const found = new Map<string, Place & { reviewer: A; reviewed: A }>();
	for (const automation of Object.values(factory.automations)) {
		const reviewer = automation.reviewedBy
			? factory.agents[automation.reviewedBy]
			: undefined;
		const reviewed = factory.agents[automation.agent];
		if (!reviewer || !reviewed || reviewer.runtime) continue;
		const runtime = agentRuntime(reviewer, factory, reviewed);
		if (runtime === agentRuntime(reviewer, factory)) continue;
		found.set(`${reviewer.name} ${reviewed.name}`, {
			reviewer,
			reviewed,
			runtime,
			model: agentModel(reviewer, factory, reviewed),
		});
	}
	return [...found.values()];
}

/**
 * Where the factory's work runs: the factory's runtime and model (its native automations and the
 * chat), each agent's, and each reviewer's that follows the agent it reviews elsewhere.
 */
export function runtimePlaces(
	factory: Staffed<Settings & { name: string }>,
): Place[] {
	return [
		{ runtime: factoryRuntime(factory), model: factoryModel(factory) },
		...Object.values(factory.agents)
			.filter((agent) => !followedPlace(factory, agent.name))
			.map((agent) => ({
				runtime: agentRuntime(agent, factory),
				model: agentModel(agent, factory),
			})),
		...followingReviewers(factory).map(({ runtime, model }) => ({
			runtime,
			model,
		})),
	];
}

/**
 * Where an agent runs that is only ever a reviewer, of agents all on another runtime than its own:
 * the runtime of the first it reviews. Undefined for any other agent, which runs where it would alone.
 */
export function followedPlace(
	factory: Staffed<Settings & { name: string }>,
	name: string,
): Place | undefined {
	const agent = factory.agents[name];
	const automations = Object.values(factory.automations);
	if (!agent || agent.runtime || automations.some((a) => a.agent === name))
		return undefined;
	const reviewed = automations.flatMap((a) => {
		const author = a.reviewedBy === name ? factory.agents[a.agent] : undefined;
		return author ? [author] : [];
	});
	const own = agentRuntime(agent, factory);
	const [first] = reviewed;
	if (!first || reviewed.some((r) => agentRuntime(agent, factory, r) === own))
		return undefined;
	return {
		runtime: agentRuntime(agent, factory, first),
		model: agentModel(agent, factory, first),
	};
}

/** The models the factory's work runs on with `runtime`, each once. */
export const modelsOn = (
	factory: Staffed<Settings & { name: string }>,
	runtime: Runtime,
): string[] => [
	...new Set(
		runtimePlaces(factory).flatMap((p) =>
			p.runtime === runtime && p.model ? [p.model] : [],
		),
	),
];

/** The provider an OpenCode model names, before its slash: mistral of mistral/mistral-large-latest. */
export const providerOf = (model: string) => model.split("/", 1)[0] ?? model;

/** A model of each runtime without a default, for the messages. */
const EXAMPLE_MODEL = "mistral/mistral-large-latest";

/** What runs the factory's agents. */
export const factoryRuntime = (factory: Settings): Runtime =>
	known(factory.runtime) ?? "claude-code";

const known = (runtime: string | undefined): Runtime | undefined =>
	runtime !== undefined && isOneOf(RUNTIMES, runtime) ? runtime : undefined;

/** What runs an agent: its own runtime, else the one of the agent it reviews, else the factory's. */
export const agentRuntime = (
	agent: Settings,
	factory: Settings,
	reviewed?: Settings,
): Runtime =>
	known(agent.runtime) ??
	(reviewed ? agentRuntime(reviewed, factory) : factoryRuntime(factory));

/**
 * The agent's model: its own, else the factory's when it runs on the factory's runtime, else the
 * default of its runtime. Undefined only where validate refuses the factory.
 */
export function agentModel(
	agent: Settings,
	factory: Settings,
	reviewed?: Settings,
): string | undefined {
	const runtime = agentRuntime(agent, factory, reviewed);
	if (agent.model) return agent.model;
	if (runtime === factoryRuntime(factory) && factory.model)
		return factory.model;
	return DEFAULT_MODEL[runtime];
}

/** The factory's model, written or the default of its runtime. */
export const factoryModel = (factory: Settings): string | undefined =>
	factory.model ?? DEFAULT_MODEL[factoryRuntime(factory)];

/** Why a model cannot run on a runtime: none and no default, or not a name of that runtime. */
export function modelProblem(
	runtime: Runtime,
	model: string | undefined,
): string | undefined {
	if (model === undefined)
		return `runtime ${runtime} has no default model: name one, like model: ${EXAMPLE_MODEL}`;
	// provider/model is OpenCode's form; Claude Code checks its own names, a Bedrock ARN included.
	const named = /^[^/:\s]+\/\S+$/.test(model);
	if (runtime === "opencode" && !named)
		return `model "${model}" is not a model of opencode, which names a provider and its model, like ${EXAMPLE_MODEL}`;
	if (runtime === "claude-code" && named)
		return `model "${model}" is not a model of claude-code, which runs Claude models like sonnet: add runtime: opencode to run it there`;
	return undefined;
}

/** An unknown runtime in factory.yaml, or in an agent.md when `factory` is given, then its model's problem. */
export function runtimeProblems(
	settings: Settings,
	factory?: Settings,
): string[] {
	if (settings.runtime !== undefined && !known(settings.runtime))
		return [unknownWord("runtime", settings.runtime, RUNTIMES)];
	// An agent that names no runtime runs where what starts it says: checked once the automations
	// are read (startedProblem, reviewerProblem).
	if (factory && settings.runtime === undefined) return [];
	const problem = modelProblem(
		agentRuntime(settings, factory ?? settings),
		agentModel(settings, factory ?? settings),
	);
	return problem ? [problem] : [];
}

/** An agent without its own runtime that runs on the factory's (started, or reviewing an agent there): its model must fit there. */
export function startedProblem(
	agent: Settings,
	factory: Settings,
): string | undefined {
	// Writing neither, it follows the factory, whose own problems are said once.
	if (agent.runtime || agent.model === undefined) return undefined;
	return modelProblem(factoryRuntime(factory), agent.model);
}

/** A reviewer without its own runtime runs on the reviewed agent's: its model must fit there. */
export function reviewerProblem(
	reviewer: Settings & { name: string },
	reviewed: Settings,
	factory: Settings,
): string | undefined {
	if (reviewer.runtime) return undefined;
	const runtime = agentRuntime(reviewer, factory, reviewed);
	if (runtime === agentRuntime(reviewer, factory)) return undefined;
	const model = agentModel(reviewer, factory, reviewed);
	const lead = `reviewed_by: agent "${reviewer.name}" runs on ${runtime}, like the agent it reviews, and`;
	if (model === undefined)
		return `${lead} ${runtime} has no default model: give the reviewer one, like model: ${EXAMPLE_MODEL}`;
	const problem = modelProblem(runtime, model);
	return problem ? `${lead} ${problem}` : undefined;
}
