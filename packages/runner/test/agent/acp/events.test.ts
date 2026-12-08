import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
	PermissionOption,
	RequestPermissionRequest,
	SessionUpdate,
	ToolKind,
} from "@agentclientprotocol/sdk";
import type { Tool } from "@openfabriq/core";
import { expect, it } from "vitest";
import {
	acpResult,
	sessionCost,
	stopFailure,
	toolStep,
} from "../../../src/agent/acp/events.js";
import { permissionAnswer } from "../../../src/agent/acp/permissions.js";
import { notACommand, text } from "../../../src/agent/acp/session.js";

const BOTH: PermissionOption[] = [
	{ optionId: "yes", name: "Allow", kind: "allow_once" },
	{ optionId: "no", name: "Reject", kind: "reject_once" },
];
const ask = (
	kind: ToolKind | undefined,
	tools: Tool[],
	options = BOTH,
	rawInput: object = { filePath: "a.md" },
	readable = ["/w"],
) =>
	permissionAnswer(
		{
			sessionId: "s",
			toolCall: { toolCallId: "t", rawInput, ...(kind ? { kind } : {}) },
			options,
		} as RequestPermissionRequest,
		tools,
		readable,
	).outcome;
const YES = { outcome: "selected", optionId: "yes" };
const NO = { outcome: "selected", optionId: "no" };

it("allows a call only of a kind the agent's tools allow, and refuses when there is nothing to refuse with", () => {
	expect(ask("execute", ["shell"])).toEqual({
		outcome: "selected",
		optionId: "yes",
	});
	expect(ask("execute", ["read", "edit"])).toEqual({
		outcome: "selected",
		optionId: "no",
	});
	expect(ask("fetch", ["web"])).toEqual({
		outcome: "selected",
		optionId: "yes",
	});
	expect(ask("think", [])).toEqual({ outcome: "selected", optionId: "yes" });
	expect(ask(undefined, ["read", "edit", "shell", "web"])).toEqual({
		outcome: "selected",
		optionId: "no",
	});
	expect(ask("delete", ["read"], [BOTH[0] as PermissionOption])).toEqual({
		outcome: "cancelled",
	});
});

it("allows a read only of files in the folders it reads, links followed, as Claude Code's file tools", () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "openfabriq-reads-")));
	const [work, runs, outside] = ["work", "runs", "outside"].map((d) => {
		mkdirSync(join(root, d));
		return join(root, d);
	}) as [string, string, string];
	writeFileSync(join(outside, "note.md"), "outside\n");
	symlinkSync(join(outside, "note.md"), join(work, "link.md"));
	symlinkSync(outside, join(work, "linkdir"));
	const read = (kind: ToolKind, rawInput: object) =>
		ask(kind, ["read"], BOTH, rawInput, [work, runs]);
	expect(read("read", { filePath: "src/new.md" })).toEqual(YES);
	expect(read("read", { filePath: join(runs, "r1/transcript.jsonl") })).toEqual(
		YES,
	);
	// A search of the whole folder: ripgrep follows no link there (measured).
	expect(read("search", { pattern: "TODO" })).toEqual(YES);
	expect(read("read", { filePath: "link.md" })).toEqual(NO);
	expect(read("read", { filePath: join(work, "linkdir/note.md") })).toEqual(NO);
	expect(read("search", { pattern: "TODO", path: "linkdir" })).toEqual(NO);
	expect(read("read", { filePath: "../outside/note.md" })).toEqual(NO);
	// The input unknown: the engine cannot tell which file.
	expect(read("read", {})).toEqual(NO);
});

it("never sends a prompt the runtime reads as a command", () => {
	const plain = [text("Fix the bug."), text("/etc/hosts is wrong")];
	expect(notACommand(plain)).toBe(plain);
	expect(notACommand([text("  /repo-notes now")])).toEqual([
		text("A message, not a command:\n\n"),
		text("  /repo-notes now"),
	]);
	// OpenCode joins the text blocks: an empty first one hides nothing.
	expect(notACommand([text(""), text("/init")])[0]).toEqual(
		text("A message, not a command:\n\n"),
	);
});

it("counts only a cost in USD, not a zero, and says why a turn the runtime cancelled failed", () => {
	const usage = (currency: string, amount = 3) =>
		({
			sessionUpdate: "usage_update",
			used: 1,
			size: 2,
			cost: { amount, currency },
		}) as SessionUpdate;
	expect(sessionCost(usage("USD"))).toBe(3);
	// A model without a price in the catalog: the run counts its budget, not a free run.
	expect(sessionCost(usage("USD", 0))).toBeUndefined();
	expect(sessionCost(usage("credits"))).toBeUndefined();
	expect(stopFailure("cancelled")).toBe("the runtime cancelled the turn");
	expect(stopFailure("end_turn")).toBeUndefined();
	expect(
		acpResult(
			{ budgetUsd: 5, timeoutMs: 60_000 },
			{
				reachedModel: false,
				turns: 0,
				tokens: { input: 0, output: 0 },
				error: new Error("spawn ENOENT"),
			},
		),
	).toEqual({
		status: "failed",
		reason: "spawn ENOENT",
		costUsd: 0,
		turns: 0,
		tokens: { input: 0, output: 0 },
	});
});

it("says how a run's cost is known: the agent's estimate, or its whole budget when it never priced a turn", () => {
	const run = { budgetUsd: 5, timeoutMs: 60_000 };
	const state = { turns: 1, tokens: { input: 1, output: 1 } };
	expect(
		acpResult(run, { ...state, reachedModel: true, costUsd: 0.3 }),
	).toMatchObject({ costUsd: 0.3, costBasis: "estimate" });
	expect(acpResult(run, { ...state, reachedModel: true })).toMatchObject({
		costUsd: 5,
		costBasis: "budget",
	});
});

it("names the bridge's tools as the engine's, whatever prefix the runtime gives a server's tools", () => {
	const call = (title: string) =>
		toolStep({
			sessionUpdate: "tool_call",
			toolCallId: "t",
			title,
			rawInput: { body: "Looked into it." },
		});
	expect(call("openfabriq_add_comment")).toMatchObject({ output: true });
	expect(call("openfabriq_run_command")).toMatchObject({
		title: "Run command",
		output: false,
	});
	expect(call("read")).toMatchObject({ output: false });
	// A factory server's tool through the bridge is no output: named as on Claude Code.
	expect(call("openfabriq_linear__search_issues")).toMatchObject({
		title: "search_issues",
		output: false,
	});
});
