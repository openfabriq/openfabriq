// Writes src/agent/opencode/providers.ts from models.dev's catalog, the one OpenCode bundles:
//   curl -o /tmp/api.json https://models.dev/api.json
//   node packages/runner/scripts/opencode-providers.mjs /tmp/api.json
// Run it again with each OpenCode version the engine is tried on.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const catalog = JSON.parse(readFileSync(process.argv[2], "utf8"));

// The providers' packages built into OpenCode: another one is downloaded from npm at the first call,
// which the agent's sandbox refuses.
const BUILT_IN = new Set([
	"@ai-sdk/openai-compatible",
	"@ai-sdk/openai",
	"@ai-sdk/anthropic",
	"@ai-sdk/google",
	"@ai-sdk/cohere",
	"@ai-sdk/alibaba",
	"@ai-sdk/mistral",
	"@ai-sdk/xai",
	"@ai-sdk/gateway",
	"@ai-sdk/cerebras",
	"@ai-sdk/deepinfra",
	"@ai-sdk/togetherai",
	"@ai-sdk/groq",
	"@ai-sdk/perplexity",
	"@ai-sdk/vercel",
	"@ai-sdk/azure",
	"@ai-sdk/amazon-bedrock",
	"@ai-sdk/google-vertex",
	"@ai-sdk/google-vertex/anthropic",
	"@openrouter/ai-sdk-provider",
]);

// Where a provider's package calls when the catalog gives no URL: its default.
const HOSTS = {
	openai: "api.openai.com",
	anthropic: "api.anthropic.com",
	google: "generativelanguage.googleapis.com",
	xai: "api.x.ai",
	groq: "api.groq.com",
	cerebras: "api.cerebras.ai",
	perplexity: "api.perplexity.ai",
	cohere: "api.cohere.com",
	deepinfra: "api.deepinfra.com",
	mistral: "api.mistral.ai",
	togetherai: "api.together.xyz",
	vercel: "ai-gateway.vercel.sh",
};

// What answers 401 to a bad key sent as a bearer token, when the catalog gives no OpenAI-compatible URL.
const CHECKS = {
	openai: "https://api.openai.com/v1/models",
	mistral: "https://api.mistral.ai/v1/models",
	groq: "https://api.groq.com/openai/v1/models",
	xai: "https://api.x.ai/v1/models",
	togetherai: "https://api.together.xyz/v1/models",
	cerebras: "https://api.cerebras.ai/v1/models",
	deepinfra: "https://api.deepinfra.com/v1/openai/models",
	openrouter: "https://openrouter.ai/api/v1/key",
};

// Several environment variables that are the same key under other names.
const ONE_KEY = new Set(["google", "zenifra"]);

// A sign-in, not a key.
const SIGN_IN = new Set(["github-copilot"]);

const providers = {};
const moreThanAKey = {};
for (const p of Object.values(catalog)) {
	const models = Object.values(p.models ?? {}).filter(
		(m) => m.tool_call && m.status !== "deprecated",
	);
	if (!models.length || SIGN_IN.has(p.id) || !BUILT_IN.has(p.npm)) continue;
	if ((p.env ?? []).length > 1 && !ONE_KEY.has(p.id)) {
		moreThanAKey[p.id] = p.name;
		continue;
	}
	const host = p.api ? new URL(p.api).hostname : HOSTS[p.id];
	if (!host) continue;
	const check =
		CHECKS[p.id] ??
		(p.api && p.npm === "@ai-sdk/openai-compatible"
			? `${p.api.replace(/\/$/, "")}/models`
			: undefined);
	providers[p.id] = { name: p.name, host, ...(check ? { check } : {}) };
}

const sorted = (o) =>
	Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

writeFileSync(
	join(import.meta.dirname, "../src/agent/opencode/providers.ts"),
	`// The model providers OpenCode calls with one key, from models.dev's catalog of ${new Date().toISOString().slice(0, 10)}
// (scripts/opencode-providers.mjs): where each is served, for the agent's sandbox, and where its key
// is tested. OpenCode's own catalog gives their models, prices and limits.

export interface Provider {
	name: string;
	host: string;
	/** What answers 401 to a bad key sent as a bearer token: how "connect provider" tests a key. */
	check?: string;
}

export const PROVIDERS: Record<string, Provider> = ${JSON.stringify(sorted(providers))};

/** The providers that need more than a key: an account, a region, a project. */
export const MORE_THAN_A_KEY: Record<string, string> = ${JSON.stringify(sorted(moreThanAKey))};
`,
);
console.log(
	`${Object.keys(providers).length} providers, ${Object.keys(moreThanAKey).length} need more than a key`,
);
