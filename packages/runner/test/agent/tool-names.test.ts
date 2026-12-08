import { expect, it } from "vitest";
import { runtimeTools } from "../../src/agent/tool-names.js";

it("names the runtime's own tools each of the agent's tools opens, run_command on both", () => {
	expect(runtimeTools("claude-code", ["read", "commands"])).toEqual({
		read: ["Read", "Grep", "Glob"],
		commands: ["run_command"],
	});
	expect(runtimeTools("opencode", ["shell", "web"])).toEqual({
		shell: ["bash"],
		web: ["webfetch"],
	});
});
