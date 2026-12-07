import type { AgentLauncher, AgentRuntime } from "./port.js";

/** One launcher for the engine: each run goes to the adapter of its runtime. */
export function launcher(runtimes: AgentRuntime[]): AgentLauncher {
	const byId = new Map(runtimes.map((r) => [r.id, r]));
	return async (run) => {
		const runtime = byId.get(run.runtime);
		if (runtime)
			return { ...(await runtime.launch(run)), runtime: run.runtime };
		return {
			status: "failed",
			reason: `runtime ${run.runtime} is not available on this engine: it runs ${[...byId.keys()].join(", ")}`,
			costUsd: 0,
			turns: 0,
			tokens: { input: 0, output: 0 },
		};
	};
}
