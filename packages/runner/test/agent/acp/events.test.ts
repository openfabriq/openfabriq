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
} from "../../../src/agent/acp/events.js";
import { permissionAnswer } from "../../../src/agent/acp/permissions.js";

const BOTH: PermissionOption[] = [
	{ optionId: "yes", name: "Allow", kind: "allow_once" },
	{ optionId: "no", name: "Reject", kind: "reject_once" },
];
const ask = (kind: ToolKind | undefined, tools: Tool[], options = BOTH) =>
	permissionAnswer(
		{
			sessionId: "s",
			toolCall: { toolCallId: "t", ...(kind ? { kind } : {}) },
			options,
		} as RequestPermissionRequest,
		tools,
	).outcome;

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

it("counts only a cost in USD, and says why a turn the runtime cancelled failed", () => {
	const usage = (currency: string) =>
		({
			sessionUpdate: "usage_update",
			used: 1,
			size: 2,
			cost: { amount: 3, currency },
		}) as SessionUpdate;
	expect(sessionCost(usage("USD"))).toBe(3);
	expect(sessionCost(usage("credits"))).toBeUndefined();
	expect(stopFailure("cancelled")).toBe("the runtime cancelled the turn");
	expect(stopFailure("end_turn")).toBeUndefined();
	expect(
		acpResult(
			{ budgetUsd: 5, timeoutMs: 60_000 },
			{ reachedModel: false, turns: 0, error: new Error("spawn ENOENT") },
		),
	).toEqual({
		status: "failed",
		reason: "spawn ENOENT",
		costUsd: 0,
		turns: 0,
		tokens: { input: 0, output: 0 },
	});
});
