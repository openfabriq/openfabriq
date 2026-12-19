// The access this machine keeps to a team's studio, from "openfabriq login": "openfabriq mcp"
// relays to that studio while it is here. Kept with the engine's other tokens, in the folder no
// agent's sandbox reads.

import { readSecrets, type Secrets, writeSecrets } from "@openfabriq/runner";
import { connectorUrls } from "@openfabriq/studio";

export type StudioLogin = NonNullable<Secrets["studio_login"]>;

export function readStudioLogin(): StudioLogin | undefined {
	const login = readSecrets().studio_login;
	return typeof login?.studio === "string" &&
		typeof login.client_id === "string" &&
		typeof login.access_token === "string" &&
		typeof login.refresh_token === "string"
		? login
		: undefined;
}

export const saveStudioLogin = (login: StudioLogin) =>
	writeSecrets("studio_login", login);

export const forgetStudioLogin = () => writeSecrets("studio_login", undefined);

/** The studio's connector addresses: it is its own authorization server. */
export const studioUrls = (studio: string) => connectorUrls(new URL(studio));

/**
 * The tokens the studio gives for these fields (an authorization code, or a refresh token), or
 * undefined when it refuses them.
 */
export async function askTokens(
	studio: string,
	fields: Record<string, string>,
	fetcher: typeof fetch = fetch,
): Promise<Pick<StudioLogin, "access_token" | "refresh_token"> | undefined> {
	const response = await fetcher(studioUrls(studio).token, {
		method: "POST",
		headers: {
			"content-type": "application/x-www-form-urlencoded",
			accept: "application/json",
		},
		body: new URLSearchParams(fields).toString(),
	});
	if (!response.ok) return undefined;
	const body = (await response.json()) as Record<string, unknown>;
	return typeof body.access_token === "string" &&
		typeof body.refresh_token === "string"
		? { access_token: body.access_token, refresh_token: body.refresh_token }
		: undefined;
}
