/** What a chat turn streams to the app. */
export type ChatEvent =
	| { type: "session"; sessionId: string }
	| { type: "text"; delta: string }
	| { type: "reasoning"; delta: string }
	| { type: "tool-call"; id: string; name: string; args: unknown }
	| { type: "tool-result"; id: string; result: unknown; isError?: boolean }
	| {
			type: "done";
			costUsd: number;
			durationMs: number;
			/** The runtime did not say the turn's cost, or cannot price its model: costUsd is 0. */
			unmeasured?: true;
	  }
	/** The person's likely next message, after `done`. */
	| { type: "suggestion"; text: string }
	| { type: "error"; message: string };
