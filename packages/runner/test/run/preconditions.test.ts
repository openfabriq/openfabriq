import type { Automation, Factory, FactoryEvent } from "@openfabriq/core";
import { expect, it } from "vitest";
import type { QueuedRun } from "../../src/engine/queue.js";
import type { GitHub, OpenPull } from "../../src/github/github.js";
import { pullRequestStillOpen } from "../../src/run/preconditions.js";
import type { RunRecord } from "../../src/state/journal.js";

const REPO = "acme/app";

const automation = (name: string, can = ["create_pull_request"]) =>
	({
		name,
		agent: "docs-keeper",
		when: [],
		can: can.map((action) => ({ action })),
	}) as unknown as Automation;

const factory = {
	repository: REPO,
	automations: {
		"keep-docs-current": automation("keep-docs-current"),
		"nightly-issues": automation("nightly-issues", ["create_issue"]),
		learning: automation("learning"),
	},
} as unknown as Factory;

const queued = (
	name = "keep-docs-current",
	event: Partial<FactoryEvent> = {},
): QueuedRun => ({
	id: "today",
	repository: REPO,
	automation: name,
	repoWide: true,
	event: {
		key: "schedule:keep-docs-current",
		event: "schedule",
		isPullRequest: false,
		actor: "",
		at: "2026-12-21T06:00:00Z",
		...event,
	},
});

/** A run of the journal that opened pull request #number, or proposed one the engine refused. */
const opened = (
	number: number,
	name = "keep-docs-current",
	status: "applied" | "refused" = "applied",
): RunRecord => ({
	id: `run-${number}`,
	repository: REPO,
	automation: name,
	agent: "docs-keeper",
	event: "schedule",
	isPullRequest: false,
	status: "succeeded",
	queuedAt: "2026-12-20T06:00:00Z",
	outputs: [
		{
			action: "create_pull_request",
			summary: "docs: sync",
			status,
			url: `https://github.com/${REPO}/pull/${number}`,
		},
	],
});

/** GitHub with these pull requests open; it fails when asked without need. */
const github = (...open: number[]) =>
	({
		openPulls: async () => open.map((number) => ({ number }) as OpenPull),
	}) as unknown as GitHub;
const unasked = {
	openPulls: async () => {
		throw new Error("GitHub must not be asked");
	},
} as unknown as GitHub;

const check = (run: QueuedRun, runs: RunRecord[], gh: GitHub) =>
	pullRequestStillOpen(run, factory, () => runs, gh);

it("waits while a pull request its automation opened is open, the last one or an older one", async () => {
	const waits = "its pull request #31 is still open: merge or close it";
	expect(await check(queued(), [opened(31)], github(31))).toBe(waits);
	expect(await check(queued(), [opened(40), opened(31)], github(31))).toBe(
		waits,
	);
});

it("waits after a merge too, as on a schedule", async () => {
	const merge = queued("keep-docs-current", {
		key: "push:abc",
		event: "default_branch.updated",
	});
	expect(await check(merge, [opened(31)], github(31))).toBe(
		"its pull request #31 is still open: merge or close it",
	);
});

it("starts once its pull requests are merged or closed, and asks GitHub only when it opened one", async () => {
	expect(await check(queued(), [opened(31)], github(7))).toBeUndefined();
	// Another automation's pull request does not hold it.
	expect(
		await check(queued(), [opened(31, "implement-ready-issues")], unasked),
	).toBeUndefined();
	expect(await check(queued(), [], unasked)).toBeUndefined();
	expect(
		await check(
			queued(),
			[opened(31, "keep-docs-current", "refused")],
			unasked,
		),
	).toBeUndefined();
});

it("never holds a run a person asked for, a run on a subject, learning, or an automation that opens no pull request", async () => {
	const never = [
		queued("keep-docs-current", {
			key: "manual:r1",
			event: "default_branch.updated",
		}),
		queued("keep-docs-current", { event: "issue.labeled", number: 4 }),
		queued("learning"),
		queued("nightly-issues"),
	];
	for (const run of never)
		expect(
			await pullRequestStillOpen(
				run,
				factory,
				() => {
					throw new Error("the journal must not be read");
				},
				unasked,
			),
		).toBeUndefined();
});
