import {
	type EventSource,
	type Factory,
	LEARNING,
	SOURCE_NAMES,
	sameName,
	subjectOf,
} from "@openfabriq/core";
import type { QueuedRun } from "../engine/queue.js";
import { isManual } from "../engine/requests.js";
import type { GitHub, Review } from "../github/github.js";
import { isChangesRequested, isFromEngine } from "../github/markers.js";
import { linearIssueGone } from "../sources/linear/subject.js";
import { sentryIssueGone } from "../sources/sentry/subject.js";
import { openingRun, type RunRecord } from "../state/journal.js";

/** Why a run from a source that is not connected cannot start. */
export function notConnected(source: EventSource): string {
	return source.kind === "linear"
		? 'the relay is not connected: run "openfabriq connect relay"'
		: `${SOURCE_NAMES[source.kind]} is not connected: run "openfabriq connect ${source.kind}"`;
}

/**
 * Why nobody waits on this run any more, when its subject was queued while it was open and is
 * over since: merged, closed, or done on Linear or Sentry.
 */
export function subjectGone(data: Record<string, unknown>): string | undefined {
	const state = (data.pull_request ?? data.issue) as
		| { state?: string }
		| undefined;
	if (state?.state && state.state !== "OPEN")
		return `the ${data.pull_request ? "pull request" : "issue"} was ${
			state.state === "MERGED" ? "merged" : "closed"
		} before the run started`;
	return linearIssueGone(data) ?? sentryIssueGone(data);
}

/**
 * For a run with no subject (a schedule, a merge) of an automation that opens pull requests: why it
 * waits, while a pull request that automation opened is still open. Run again, it would redo the
 * same work in a second one. A run a person asked for, and learning, which follows each of its
 * pull requests, never wait. `runs`: the journal of the project, read only for a run concerned.
 */
export async function pullRequestStillOpen(
	run: QueuedRun,
	factory: Factory,
	runs: () => RunRecord[],
	github: GitHub,
): Promise<string | undefined> {
	if (
		subjectOf(run.event.event) !== "none" ||
		isManual(run.event) ||
		run.automation === LEARNING ||
		!factory.automations[run.automation]?.can.some(
			(p) => p.action === "create_pull_request",
		)
	)
		return undefined;
	const journal = runs();
	const opened = (r: RunRecord) =>
		r.automation === run.automation &&
		r.outputs.some(
			(o) => o.action === "create_pull_request" && o.status === "applied",
		);
	// No pull request yet: no need to ask GitHub.
	if (!journal.some(opened)) return undefined;
	const open = (await github.openPulls(factory.repository)).find((pull) => {
		const opener = openingRun(journal, pull.number);
		return opener !== undefined && opened(opener);
	});
	return open
		? `its pull request #${open.number} is still open: merge or close it`
		: undefined;
}

/** The rounds of changes the engine requested on a pull request: anyone can copy its mark into a review. */
function engineReviewRounds(reviews: Review[], me: string): number {
	return reviews.filter(
		(r) =>
			sameName(me, r.user?.login) &&
			isFromEngine(r.body) &&
			(isChangesRequested(r.body) || r.state === "CHANGES_REQUESTED"),
	).length;
}

/** For a run on changes requested, the engine's rounds when they reach review_rounds. */
export async function reviewRoundsReached(
	run: QueuedRun,
	factory: Factory,
	github: GitHub,
): Promise<number | undefined> {
	if (
		run.event.event !== "pull_request.changes_requested" ||
		run.number === undefined
	)
		return undefined;
	const me = await github.currentUser();
	const rounds = engineReviewRounds(
		await github.reviews(factory.repository, run.number),
		me,
	);
	return rounds >= factory.limits.review_rounds ? rounds : undefined;
}
