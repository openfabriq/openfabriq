import { z } from "zod";
import { cut } from "../chat/transcript.js";
import { errorText } from "../files.js";
import { type EngineTool, engineTool } from "./port.js";

// What Claude Code's Grep and Glob give an agent that reads, for Pi, which has no search of its own:
// git's, on the checkout. A pathspec cannot leave it; the caller's git must not trust a `.git` the agent
// can write, or a work tree it points elsewhere would be searched instead.

/** Pi's search tools, and the names the transcript and the studio know them by: Claude Code's. */
export const SEARCH_TOOLS: Record<string, string> = {
	search_code: "Grep",
	list_files: "Glob",
};

/** `git` runs the engine's git in the checkout with these arguments and returns its output. */
export function codeSearchTools(
	git: (args: string[]) => Promise<string>,
): EngineTool[] {
	const answer = (args: string[], none: string) =>
		git(args).then(
			(out) => ({ text: cut(out || none, 20_000) }),
			// git grep finds nothing with code 1 and no message.
			(error) =>
				/exited with code 1, without a message/.test(errorText(error))
					? { text: none }
					: { text: errorText(error), isError: true },
		);
	// Git's own glob; files the agent created count too, those .gitignore names do not.
	const where = (path?: string) => (path ? ["--", `:(glob)${path}`] : []);
	return [
		engineTool({
			name: "search_code",
			description:
				"Lines of the code that match a regular expression (extended syntax), with their file and line number. `path` keeps the files that match a glob, like src/**/*.ts.",
			schema: { pattern: z.string().min(1), path: z.string().optional() },
			run: ({ pattern, path }) =>
				answer(
					[
						"grep",
						"--untracked",
						"-n",
						"-I",
						"-E",
						"-e",
						pattern,
						...where(path),
					],
					"No match.",
				),
		}),
		engineTool({
			name: "list_files",
			description:
				"The files of the code, without those .gitignore names. `path` keeps those that match a glob, like src/**/*.ts.",
			schema: { path: z.string().optional() },
			run: ({ path }) =>
				answer(
					[
						"ls-files",
						"--cached",
						"--others",
						"--exclude-standard",
						...where(path),
					],
					"No file.",
				),
		}),
	];
}

/** A search call's arguments as the studio reads Claude Code's Grep and Glob. */
export function searchInput(name: string, args: unknown): unknown {
	const { pattern, path } = (args ?? {}) as Record<string, unknown>;
	return name === "list_files"
		? { pattern: path ?? "**" }
		: { pattern, ...(path ? { glob: path } : {}) };
}
