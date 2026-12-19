import { type Factory, includesName } from "@openfabriq/core";
import { z } from "zod";
import {
	type EngineTool,
	engineTool,
	failed,
	type ToolAnswer,
} from "../agent/port.js";
import { askedText, askManualRun } from "../engine/requests.js";
import { errorText } from "../files.js";
import type { GitHub } from "../github/github.js";
import { requestCredit } from "../github/markers.js";

/** Who calls the MCP server, for the tools that write. */
export type McpCaller =
	/** On stdio: the machine is the door, as for `openfabriq run`; `by` is its git user name. */
	| { on: "machine"; by: string }
	/** The studio's /mcp: the GitHub login the access was granted to. A password's access only reads. */
	| { on: "remote"; login: string };

/**
 * Who asks, or why they may not. A manual run is never marked untrusted, and what the engine's
 * account opens starts automations as a maintainer's would: over the network, only maintainers.
 */
function askerOf(
	repository: string,
	factory: Factory,
	caller: McpCaller,
): string | ToolAnswer {
	if (factory.mcpWrites === false)
		return failed(
			`The factory of ${repository} turns off writing over MCP (mcp_writes: false in openfabriq/factory.yaml): assistants only read it. Run "openfabriq run" in a terminal, or open the issue on GitHub.`,
		);
	if (caller.on === "machine") return caller.by;
	if (!includesName(factory.maintainers, caller.login))
		return failed(
			`${caller.login} is not in the maintainers of ${repository}'s factory: only they ask for runs and open requests over MCP. The factory's maintainers list is in openfabriq/factory.yaml.`,
		);
	return caller.login;
}

/** The labels that start an automation of the factory on an issue: any, when a trigger has no labels filter. */
function startingLabels(factory: Factory): string[] | "any" {
	const triggers = Object.values(factory.automations).flatMap((a) =>
		a.when.filter((t) => t.event === "issue.labeled"),
	);
	if (triggers.some((t) => !t.labels)) return "any";
	return [...new Set(triggers.flatMap((t) => t.labels ?? []))].sort();
}

const NUMBER = z.number().int().positive();

/** The MCP server's tools that write: a manual run, and a request as an issue. Never the chat's. */
export function writeTools(
	repository: string,
	factory: Factory,
	caller: McpCaller,
	/** With the engine's GitHub identity: the team's app when one is set up, else gh's account. */
	createIssue: GitHub["createIssue"],
): EngineTool[] {
	return [
		engineTool({
			name: "run_automation",
			description:
				"Writes: asks the engine of `openfabriq start` for a manual run of an automation, as `openfabriq run` does. The run costs money, within the factory's limits. Pass issue or pr when the automation starts on one. Use it to run an automation again, or now instead of at its schedule.",
			schema: {
				automation: z
					.string()
					.describe("The automation's folder name in openfabriq/automations/"),
				issue: NUMBER.optional().describe("The issue it runs on"),
				pr: NUMBER.optional().describe("The pull request it runs on"),
			},
			run: async ({ automation: name, issue, pr }) => {
				const by = askerOf(repository, factory, caller);
				if (typeof by !== "string") return by;
				if (issue !== undefined && pr !== undefined)
					return failed("Pass issue or pr, not both.");
				// Own keys only: "constructor" is no automation.
				const automation = Object.hasOwn(factory.automations, name)
					? factory.automations[name]
					: undefined;
				if (!automation)
					return failed(
						`No automation "${name}" in the applied factory of ${repository}. Check its folder name in openfabriq/automations/, and that it is applied.`,
					);
				const number = issue ?? pr;
				const asked = askManualRun(repository, automation, {
					...(number !== undefined ? { number } : {}),
					isPullRequest: pr !== undefined,
					by,
					via: "mcp",
				});
				return typeof asked === "string"
					? failed(asked)
					: { text: askedText(repository, asked) };
			},
		}),
		engineTool({
			name: "create_request",
			description:
				"Writes: opens an issue on the project's repository, with the engine's GitHub account, and names who asked. With label, one that starts an automation of the factory (such as the label that hands an issue to the agents), the factory takes the request on. Use it to hand a task to the factory instead of doing it here; write the issue as the agents need it: what, why, and how to know it is done.",
			schema: {
				title: z.string().min(1).describe("The issue's title"),
				body: z.string().describe("The issue's body, in Markdown"),
				label: z
					.string()
					.optional()
					.describe("A label that starts an automation of the factory"),
			},
			run: async ({ title, body, label }) => {
				const by = askerOf(repository, factory, caller);
				if (typeof by !== "string") return by;
				if (label !== undefined) {
					const labels = startingLabels(factory);
					if (labels !== "any" && !includesName(labels, label))
						return failed(
							`No automation of ${repository} starts on the label "${label}". Labels that start one: ${labels.join(", ") || "none"}.`,
						);
				}
				try {
					const url = await createIssue(repository, {
						title,
						body: `${body}\n\n${requestCredit(caller.on === "remote" ? `@${by}` : by)}`,
						...(label !== undefined ? { labels: [label] } : {}),
					});
					const number = /\/issues\/(\d+)$/.exec(url)?.[1];
					return {
						text: `Opened #${number} on ${repository}: ${url}${label ? `, labeled ${label}` : ""}`,
					};
				} catch (error) {
					return failed(`GitHub refused the issue: ${errorText(error)}`);
				}
			},
		}),
	];
}
