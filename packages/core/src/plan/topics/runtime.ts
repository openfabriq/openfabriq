import {
	agentModel,
	agentRuntime,
	factoryRuntime,
	followedPlace,
	followingReviewers,
	type Place,
	providerOf,
} from "../../factory/runtime.js";
import type { Agent, Factory } from "../../factory/types.js";
import type { PlanTopic } from "./topic.js";

// Where agents send their prompts and the code they read: a new runtime, or a new provider of a
// model, is a security change in either direction.

/** Who receives the agent's work: Anthropic through Claude Code, else the provider its model names. */
const receiver = (p: Place) =>
	p.runtime === "claude-code" ? "Anthropic" : providerOf(p.model ?? "");

const text = (p: Place) => `${p.runtime}, model ${p.model ?? "none"}`;

const moved = (was: Place, now: Place) =>
	was.runtime !== now.runtime || receiver(was) !== receiver(now);

/** What a person should know before work runs on OpenCode: told once, under the first line that puts it there. */
const OPENCODE_NOTES = [
	"  on opencode, a run can spend past usd_per_run during one turn: OpenCode tells the cost when the turn ends",
	"  on opencode, a model without a price, like an endpoint of your own, counts each run as its whole usd_per_run",
	"  OpenCode keeps the provider's key in its process, within reach of the agent's shell: give it a key of its own, with a spending limit at the provider",
];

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
	let noted = false;
	const add = (line: string, was: Place | undefined, place: Place) => {
		security.push(line);
		if (noted || place.runtime !== "opencode" || was?.runtime === "opencode")
			return;
		noted = true;
		security.push(...OPENCODE_NOTES);
	};
	const now: Place = { runtime: factoryRuntime(after), model: after.model };
	const then: Place | undefined = before && {
		runtime: factoryRuntime(before),
		model: before.model,
	};
	if (then) {
		const was = then;
		if (moved(was, now))
			add(
				`~ agents now run on ${text(now)} (was ${text(was)}): their prompts and the code they read go to ${receiver(now)}`,
				was,
				now,
			);
	} else if (now.runtime !== "claude-code")
		add(
			`+ agents run on ${text(now)}: their prompts and the code they read go to ${receiver(now)}`,
			undefined,
			now,
		);
	const agents = Object.values(after.agents).sort((x, y) =>
		x.name.localeCompare(y.name),
	);
	for (const agent of agents) {
		// A reviewer that only follows the agents it reviews: the reviewers' lines below say where.
		if (followedPlace(after, agent.name)) continue;
		const previous = before?.agents[agent.name];
		const place = agentPlace(agent, after);
		// A reviewer that only followed before was where its reviewed agents were.
		const was =
			previous && before
				? (followedPlace(before, agent.name) ?? agentPlace(previous, before))
				: now;
		if (!moved(was, place)) continue;
		// An agent where the factory was and is moves with it: the line above says it.
		if (!moved(place, now) && !moved(was, then ?? now)) continue;
		add(
			previous
				? `~ agent ${agent.name} now runs on ${text(place)} (was ${text(was)}): its prompts and the code it reads go to ${receiver(place)}`
				: `+ agent ${agent.name} runs on ${text(place)}: its prompts and the code it reads go to ${receiver(place)}`,
			was,
			place,
		);
	}
	// A reviewer that follows the agent it reviews elsewhere sends the change there.
	const reviewersBefore = before ? followingReviewers(before) : [];
	for (const { reviewer, reviewed, runtime, model } of followingReviewers(
		after,
	)) {
		const place: Place = { runtime, model };
		const earlier = reviewersBefore.find(
			(r) =>
				r.reviewer.name === reviewer.name && r.reviewed.name === reviewed.name,
		);
		const previous = before?.agents[reviewer.name];
		const was: Place = earlier
			? { runtime: earlier.runtime, model: earlier.model }
			: previous && before
				? agentPlace(previous, before)
				: now;
		if (!moved(was, place)) continue;
		add(
			`~ agent ${reviewer.name}, reviewing ${reviewed.name}, runs on ${text(place)} (was ${text(was)}): the change it reads goes to ${receiver(place)}`,
			was,
			place,
		);
	}
	return { security, settings: [] };
}
