import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { secretsPath, writeSecrets } from "@openfabriq/runner";
import { beforeEach } from "vitest";

// Shared by the tests of "openfabriq connect": a fresh home, and what each fake saw.

export const RELAY = "https://openfabriq-relay.acme.workers.dev";
export let home: string;
export let calls: string[];
export let printed: string[];

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "openfabriq-home-"));
	process.env.OPENFABRIQ_HOME = home;
	calls = [];
	printed = [];
});

export const saved = () => JSON.parse(readFileSync(secretsPath(), "utf8"));

export const withRelay = () =>
	writeSecrets("relay", { url: RELAY, token: "rt" });
