// What an address of the operator may hold, for connect and for the engine.

/** Over http a token would travel in clear: only to a server on this machine. */
export function isSafeUrl(url: string): boolean {
	const parsed = URL.canParse(url) ? new URL(url) : undefined;
	return (
		parsed?.protocol === "https:" ||
		(parsed?.protocol === "http:" &&
			["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname))
	);
}

/** A user, a password, a query or a fragment: what would carry a secret into the agents' reach. */
export const carriesCredential = (url: URL) =>
	Boolean(url.username || url.password || url.search || url.hash);
