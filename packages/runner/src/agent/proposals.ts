import type { Risk } from "@openfabriq/core";
import type { CloseReason } from "../github/github.js";

// What an agent hands the engine through the port: the outputs it proposes, and a reviewer's
// verdict. The engine decides what becomes of them; the agent writes nothing itself.

/** One output the agent proposes; the engine applies it after the run, if the factory allows it. */
export type Proposal =
	| { action: "add_comment"; body: string }
	| { action: "add_labels"; labels: string[] }
	| { action: "remove_labels"; labels: string[] }
	| {
			action: "create_pull_request";
			title: string;
			body: string;
			/** From can.create_pull_request, never from the agent. */
			labels?: string[];
	  }
	| { action: "push_to_pull_request"; summary: string }
	| { action: "request_changes"; body: string }
	| {
			action: "create_issue";
			title: string;
			body: string;
			/** From can.create_issue, never from the agent. */
			labels?: string[];
	  }
	| {
			action: "close_issue";
			/** GitHub's reason; left out, GitHub says completed. */
			reason?: CloseReason;
	  }
	| { action: "close_pr" }
	| { action: "merge_pull_request" };

export const VERDICTS = ["approved", "needs_changes", "needs_human"] as const;
export type VerdictWord = (typeof VERDICTS)[number];

export interface Finding {
	file?: string | undefined;
	line?: number | undefined;
	problem: string;
	suggestion?: string | undefined;
	/** A blocking finding stops the change; another is a remark. */
	blocking: boolean;
}

export interface Verdict {
	verdict: VerdictWord;
	/** approved only: how much could break, which the engine puts on the pull request as a label. */
	risk?: Risk | undefined;
	/** One line. */
	summary: string;
	findings: Finding[];
}
