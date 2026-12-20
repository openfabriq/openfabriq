import { describe, expect, it } from "vitest";
import { setUpAssistants } from "../../src/commands/mcp-setup.js";

/** A machine whose commands answer as given; a missing answer is a command that fails. */
function machine(answers: Record<string, string>) {
	const ran: string[] = [];
	const run = async (command: string, args: string[]) => {
		const line = [command, ...args].join(" ");
		ran.push(line);
		const answer = answers[line];
		if (answer === undefined) throw new Error(`${line}: failed`);
		return answer;
	};
	return { run, ran };
}

const both = () => true;
const only = (command: string) => (name: string) => name === command;
const CLAUDE_ADD = "claude mcp add --scope user openfabriq -- openfabriq mcp";
const OPENCODE_ADD = "opencode mcp add --global openfabriq -- openfabriq mcp";

describe("setUpAssistants", () => {
	it("adds the server to the assistants that lack it, with their own commands", async () => {
		const { run, ran } = machine({
			"opencode debug config": JSON.stringify({ mcp: {} }),
			[CLAUDE_ADD]: "",
			[OPENCODE_ADD]: "",
		});
		const { lines, failed } = await setUpAssistants({ run, installed: both });
		expect(failed).toBe(false);
		expect(lines).toEqual([
			"✓ Claude Code: added",
			"✓ OpenCode: added",
			"Restart them if they are open.",
		]);
		expect(ran).toContain(CLAUDE_ADD);
		expect(ran).toContain(OPENCODE_ADD);
	});

	it("leaves an assistant that has it, by name, through the plugin or in OpenCode's new format", async () => {
		const { run, ran } = machine({
			"claude mcp get plugin:openfabriq:openfabriq": "",
			"opencode debug config": JSON.stringify({
				mcp: { servers: { openfabriq: { type: "local" } } },
			}),
		});
		expect((await setUpAssistants({ run, installed: both })).lines).toEqual([
			"✓ Claude Code: already set up",
			"✓ OpenCode: already set up",
		]);
		expect(ran.filter((line) => line.includes(" add "))).toEqual([]);
	});

	it("leaves Claude Code alone when it reaches openfabriq through a claude.ai connector", async () => {
		const { run, ran } = machine({
			"claude mcp get claude.ai openfabriq": "",
		});
		expect(
			(await setUpAssistants({ run, installed: only("claude") })).lines,
		).toEqual(["✓ Claude Code: already set up"]);
		expect(ran).not.toContain(CLAUDE_ADD);
	});

	it("adds nothing without a yes, and says how to do it later", async () => {
		const { run, ran } = machine({
			[CLAUDE_ADD]: "",
		});
		const asked: string[] = [];
		const { lines } = await setUpAssistants({
			run,
			installed: only("claude"),
			confirm: async (question) => {
				asked.push(question);
				return false;
			},
		});
		expect(asked).toEqual(['Add "openfabriq mcp" to Claude Code?']);
		expect(lines).toEqual([
			'Not added: "openfabriq mcp setup" adds it to Claude Code.',
		]);
		expect(ran).not.toContain(CLAUDE_ADD);
	});

	it("falls back to the add of OpenCode versions that have no --global", async () => {
		const older = "opencode mcp add openfabriq -- openfabriq mcp";
		const machined = machine({ "opencode debug config": "{}", [older]: "" });
		// Such a version answers --global with its usage on stderr.
		const run: typeof machined.run = (command, args) =>
			args.includes("--global")
				? Promise.reject(
						new Error(
							`${command}: add an MCP server\n\nOptions:\n  -h, --help`,
						),
					)
				: machined.run(command, args);
		expect(
			(await setUpAssistants({ run, installed: only("opencode") })).lines,
		).toEqual(["✓ OpenCode: added", "Restart them if they are open."]);
	});

	it("adds nothing to an assistant whose settings it could not read", async () => {
		const { run, ran } = machine({ [OPENCODE_ADD]: "" });
		const { lines, failed } = await setUpAssistants({
			run,
			installed: only("opencode"),
		});
		expect(failed).toBe(true);
		expect(lines).toEqual([
			"✗ OpenCode: could not check its settings (opencode debug config: failed)",
		]);
		expect(ran).not.toContain(OPENCODE_ADD);
	});

	it("does not retry without --global when OpenCode failed for another reason", async () => {
		const older = "opencode mcp add openfabriq -- openfabriq mcp";
		const { run, ran } = machine({
			"opencode debug config": "{}",
			[older]: "",
		});
		const { failed } = await setUpAssistants({
			run,
			installed: only("opencode"),
		});
		expect(failed).toBe(true);
		expect(ran).not.toContain(older);
	});

	it("says which one it could not set up", async () => {
		const { run } = machine({});
		const { lines, failed } = await setUpAssistants({
			run,
			installed: only("claude"),
		});
		expect(failed).toBe(true);
		expect(lines).toEqual([`✗ Claude Code: not added (${CLAUDE_ADD}: failed)`]);
	});

	it("points at Claude Desktop's setup when neither assistant is installed", async () => {
		const { lines } = await setUpAssistants({
			run: machine({}).run,
			installed: () => false,
		});
		expect(lines[0]).toMatch(/^Neither Claude Code nor OpenCode/);
	});
});
