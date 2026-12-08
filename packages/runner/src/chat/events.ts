import type { Runtime } from "@openfabriq/core";

/** What a chat turn streams to the app. */
export type ChatEvent =
	/** First: what answers this turn. */
	| { type: "runtime"; runtime: Runtime; model: string }
	| { type: "session"; sessionId: string }
	| { type: "text"; delta: string }
	| { type: "reasoning"; delta: string }
	| { type: "tool-call"; id: string; name: string; args: unknown }
	| { type: "tool-result"; id: string; result: unknown; isError?: boolean }
	| {
			type: "done";
			costUsd: number;
			durationMs: number;
			/**
			 * How the cost is known, as for a run: the runtime's estimate at the list price, or its whole
			 * usd_per_run when the runtime did not say it or cannot price its model. Absent: measured.
			 */
			costBasis?: "estimate" | "budget";
	  }
	/** The person's likely next message, after `done`. */
	| { type: "suggestion"; text: string }
	| { type: "error"; message: string };
