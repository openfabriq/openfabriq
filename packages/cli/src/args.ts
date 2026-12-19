import { parseArgs } from "node:util";

/** The command, its folder and its flags, wherever the flags stand on the line. */
export function readCommandLine(args: string[]) {
	try {
		const { positionals, values } = parseArgs({
			args,
			allowPositionals: true,
			options: {
				yes: { type: "boolean", default: false },
				example: { type: "string" },
				runtime: { type: "string" },
				interval: { type: "string" },
				port: { type: "string" },
				issue: { type: "string" },
				pr: { type: "string" },
				project: { type: "string" },
				url: { type: "string" },
				remove: { type: "boolean", default: false },
				org: { type: "string" },
				skill: { type: "string" },
				agent: { type: "string" },
				area: { type: "string" },
				workflows: { type: "boolean", default: false },
				help: { type: "boolean", short: "h", default: false },
				version: { type: "boolean", short: "v", default: false },
			},
		});
		const [given, dir = "."] = positionals;
		// --help, -h and help print the usage, as no command does.
		const command = values.help || given === "help" ? undefined : given;
		return { command, dir, positionals, values };
	} catch (error) {
		if (
			error instanceof TypeError &&
			"code" in error &&
			typeof error.code === "string" &&
			error.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION"
		) {
			throw new Error(
				`${error.message.split(".")[0]}: try "--help" to see the valid options`,
				{ cause: error },
			);
		}
		throw error;
	}
}

export type CommandLine = ReturnType<typeof readCommandLine>;

/** Commands whose output says how they went: in a terminal, it is led by ✓ (or ✗ on failure). */
const REPORTS = [
	"init",
	"apply",
	"connect",
	"login",
	"deploy",
	"secret",
	"skill",
	"update",
];

export const reportsHowItWent = (command: string | undefined) =>
	REPORTS.includes(command ?? "");
