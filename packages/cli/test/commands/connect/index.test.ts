import { expect, it } from "vitest";
import { connectCommand } from "../../../src/commands/connect/index.js";

it("names the services it knows", async () => {
	expect(
		await connectCommand("notion", { ask: async () => "", print: () => {} }),
	).toEqual({
		code: 1,
		output:
			"Usage: openfabriq connect github [--org name] [--workflows] [--url u] | github token <owner/repo> | github env | relay [--url <url>] | slack | linear | sentry | webhook <name> [--remove] | provider <id> [--remove] | endpoint <name> --url <base URL> [--remove] | claude-gateway --url <base URL> [--remove]",
	});
});
