import {
	agentModel,
	agentRuntime,
	factoryRuntime,
} from "../../factory/runtime.js";
import type { Agent, Factory } from "../../factory/types.js";
import type { Runtime } from "../../vocabulary.js";
import type { PlanTopic } from "./topic.js";

// Where agents send their prompts and the code they read: a new runtime, or a new provider of a
// model, is a security change in either direction.

interface Place {
	runtime: Runtime;
	model: string | undefined;
}

/** Who receives the agent's work: Anthropic through Claude Code, else the provider its model names. */
const receiver = (p: Place) =>
	p.runtime === "claude-code" ? "Anthropic" : (p.model?.split("/")[0] ?? "");

const text = (p: Place) => `${p.runtime}, model ${p.model ?? "none"}`;

const moved = (was: Place, now: Place) =>
	was.runtime !== now.runtime || receiver(was) !== receiver(now);

const agentPlace = (agent: Agent, factory: Factory): Place => ({
	runtime: agentRuntime(agent, factory),
	model: agentModel(agent, factory),
});

/** The factory's runtime or provider changed, then each agent that names its own. */
export function runtimeChanges(
	before: Factory | undefined,
	after: Factory,
): PlanTopic {
	const security: string[] = [];
	const now: Place = { runtime: factoryRuntime(after), model: after.model };
	if (before) {
		const was: Place = { runtime: factoryRuntime(before), model: before.model };
		if (moved(was, now))
			security.push(
				`~ agents now run on ${text(now)} (was ${text(was)}): their prompts and the code they read go to ${receiver(now)}`,
			);
	} else if (now.runtime !== "claude-code")
		security.push(
			`+ agents run on ${text(now)}: their prompts and the code they read go to ${receiver(now)}`,
		);
	const agents = Object.values(after.agents).sort((x, y) =>
		x.name.localeCompare(y.name),
	);
	for (const agent of agents) {
		const previous = before?.agents[agent.name];
		// An agent that follows the factory moves with it: the line above says it.
		if (!agent.runtime && !previous?.runtime) continue;
		const place = agentPlace(agent, after);
		const was = previous && before ? agentPlace(previous, before) : now;
		if (!moved(was, place)) continue;
		security.push(
			previous
				? `~ agent ${agent.name} now runs on ${text(place)} (was ${text(was)}): its prompts and the code it reads go to ${receiver(place)}`
				: `+ agent ${agent.name} runs on ${text(place)}: its prompts and the code it reads go to ${receiver(place)}`,
		);
	}
	return { security, settings: [] };
}
