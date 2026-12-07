import { homedir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sandboxProcess } from "../../src/workspace/sandboxed-commands.js";

it("resolves ~ with the engine's home: the process that builds the sandbox gets the command's HOME, a runtime's own", () => {
	const args = sandboxProcess(
		{
			network: { allowedDomains: [], deniedDomains: [] },
			filesystem: {
				denyRead: ["~/.ssh", "~", "/etc/opencode"],
				allowWrite: ["~/work"],
				denyWrite: [],
			},
		},
		"true",
	);
	const config = JSON.parse(args[5] ?? "{}");
	expect(config.filesystem).toEqual({
		denyRead: [join(homedir(), ".ssh"), homedir(), "/etc/opencode"],
		allowWrite: [join(homedir(), "work")],
		denyWrite: [],
	});
});
