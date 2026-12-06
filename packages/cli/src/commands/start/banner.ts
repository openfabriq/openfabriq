import {
	CLAUDE_CODE,
	type Factory,
	modelUsers,
	sentenceList,
} from "@openfabriq/core";
import type { ProviderAccess, WikiView } from "@openfabriq/runner";
import type { StudioAccess } from "@openfabriq/studio";
import { brand, dim } from "../../ui.js";

// What "start" says when it starts: the studio's address and what the engine watches, as a block
// in a terminal or as log lines in a pipe, and the hints it logs once.

/** What "start" says when it starts. */
export interface StartFacts {
	address: string;
	watching: string[];
	everySeconds: number;
	/** Each provider, what goes through it and the credential it takes: see providerRows. */
	providers: string[];
	/** Where and how to sign in, when the studio has a password or GitHub: "<address> with GitHub". */
	signIn?: string;
}

/** Where and how to sign in to the studio, when it has a password or GitHub. */
export function signInAddress(access: StudioAccess, port: number) {
	const how = [
		...(access.github ? ["GitHub"] : []),
		...(access.password ? ["OPENFABRIQ_STUDIO_PASSWORD"] : []),
	].join(" or ");
	return how
		? `${access.url?.origin ?? `http://127.0.0.1:${port}`} with ${how}`
		: undefined;
}

/**
 * Each provider the applied factories send work to, what goes through it, and the credential the
 * engine reaches it with. With no factory yet, the chat runs on Claude Code.
 */
export function providerRows(
	factories: Factory[],
	claude: string,
	access: Record<string, ProviderAccess>,
): string[] {
	const users = new Map<string, Set<string>>(
		factories.length ? [] : [[CLAUDE_CODE, new Set(["the chat"])]],
	);
	for (const factory of factories)
		for (const [provider, names] of Object.entries(modelUsers(factory)))
			users.set(provider, new Set([...(users.get(provider) ?? []), ...names]));
	const chatFirst = (a: string, b: string) =>
		a === "the chat" ? -1 : b === "the chat" ? 1 : a.localeCompare(b);
	// Claude Code first, then the providers in the order the factories name them.
	return [...users]
		.sort(([a], [b]) => Number(b === CLAUDE_CODE) - Number(a === CLAUDE_CODE))
		.map(([provider, names]) => {
			const what = [...names].sort(chatFirst);
			const reach = access[provider];
			const how =
				provider === CLAUDE_CODE
					? claude
					: reach?.ready === "login"
						? "a login in pi-auth.json"
						: reach?.ready === "key"
							? "a key in the engine's environment"
							: `no login or key yet: ${reach?.fix}`;
			return `${provider} for ${sentenceList(what)}: ${how}`;
		});
}

/** The hint under the studio's address. */
const STUDIO_HINT = "open it to follow the runs · Ctrl-C stops the engine";

/** The words of `text` in lines of at most `width` characters; a longer word stays whole. */
function wrapWords(text: string, width: number): string[] {
	const lines: string[] = [];
	for (const word of text.split(" ")) {
		const last = lines.at(-1);
		if (last !== undefined && `${last} ${word}`.length <= width)
			lines[lines.length - 1] = `${last} ${word}`;
		else lines.push(word);
	}
	return lines;
}

/**
 * What "start" shows first in a terminal: the studio's address, then what the engine watches, in
 * `width` columns. Values wrap under themselves, never under their label; the address is never cut,
 * or it would not open from the terminal: when it does not fit after its label, it gets its own line.
 */
export function startBlock(facts: StartFacts, width = 80): string[] {
	const indent = 12;
	const row = (label: string, lines: string[]) =>
		lines.map(
			(line, i) => `  ${(i === 0 ? label : "").padEnd(indent - 2)}${line}`,
		);
	const room = Math.max(20, width - indent);
	const every = `every ${facts.everySeconds} s`;
	const watching = `${facts.watching.join(", ")}, ${every}`;
	return [
		...(indent + facts.address.length <= width
			? row("Studio", [facts.address, STUDIO_HINT])
			: [...row("Studio", wrapWords(STUDIO_HINT, room)), `  ${facts.address}`]),
		...(facts.signIn ? row("Sign in", wrapWords(facts.signIn, room)) : []),
		...row(
			"Watching",
			watching.length <= room ? [watching] : [...facts.watching, every],
		),
		// A provider's words that wrap go two columns in, apart from the next provider.
		...row(
			"Providers",
			facts.providers.flatMap((line) =>
				wrapWords(line, room - 2).map((part, i) => (i ? `  ${part}` : part)),
			),
		),
	];
}

/** Prints the start block, its address and hint styled, then the title of the log. */
export function announce(facts: StartFacts) {
	const block = startBlock(
		facts,
		process.stdout.columns || 80, // 0 in some terminals that do not say their size
	);
	console.log(
		[
			"",
			...block.map((line) =>
				line
					.replace(facts.address, brand(facts.address))
					.replace(STUDIO_HINT, dim(STUDIO_HINT)),
			),
			"",
			dim("  ── activity ──"),
		].join("\n"),
	);
}

/** What "start" logs first when its output is no terminal: a pipe or Docker keeps the lines. */
export function plainStartLines(facts: StartFacts): string[] {
	return [
		`watching ${facts.watching.join(", ")} every ${facts.everySeconds} s`,
		...facts.providers,
		`studio on ${facts.address}`,
		...(facts.signIn ? [`studio: sign in at ${facts.signIn}`] : []),
	];
}

/**
 * A wiki that is on but was never generated: nothing runs until someone asks, so say how, once
 * per start. Silent once it exists, when it is off, or before the clone has the default branch.
 */
export function wikiHint(
	repository: string,
	view: WikiView | undefined,
): string | undefined {
	if (!view?.commit || view.pages.includes("index.md")) return undefined;
	return `${repository}: no wiki yet. Generate it on the studio's Wiki page or with "openfabriq run wiki"; removing "wiki" from factory.yaml turns it off.`;
}
