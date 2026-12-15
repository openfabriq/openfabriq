import { expect, it } from "vitest";
import {
	ago,
	dateTime,
	duration,
	linkText,
	money,
	outputHeadline,
	placeOf,
	runTitle,
	serverWhere,
	tokens,
} from "../../../app/src/lib/format.js";
import type { RunRecord } from "../../../app/src/lib/types.js";

it("names where a link leads", () => {
	expect(placeOf("https://github.com/acme/shop/issues/4")).toBe("GitHub");
	expect(placeOf("https://acme.slack.com/archives/C1/p1")).toBe("Slack");
	expect(placeOf("https://linear.app/acme/issue/ENG-1")).toBe("Linear");
	expect(placeOf("https://acme.sentry.io/issues/9/")).toBe("Sentry");
	expect(placeOf("https://git.acme.dev/x")).toBe("git.acme.dev");
	expect(placeOf("not a url")).toBe("its site");
});

it("says what an output's link opens, in words a person reads", () => {
	const repo = "https://github.com/acme/shop";
	expect(linkText(`${repo}/pull/51`)).toBe("Open PR #51");
	expect(linkText(`${repo}/issues/4`)).toBe("Open issue #4");
	expect(linkText(`${repo}/issues/4#issuecomment-9`)).toBe("Open comment");
	expect(linkText(`${repo}/pull/51#issuecomment-9`)).toBe("Open comment");
	expect(linkText(`${repo}/pull/51#pullrequestreview-3`)).toBe("Open review");
	expect(linkText("https://acme.slack.com/archives/C1/p1")).toBe(
		"Open on Slack",
	);
	expect(linkText("https://linear.app/acme/issue/ENG-1")).toBe(
		"Open on Linear",
	);
});

it("drops the subject a title starts with, since the page shows it just before", () => {
	const run = {
		automation: "investigate-sentry-errors",
		event: "sentry.issue.created",
		isPullRequest: false,
		source: { kind: "sentry", label: "WEB-APP-3F" },
		title: "WEB-APP-3F TypeError: cart is undefined",
	} as RunRecord;
	expect(runTitle(run)).toBe("TypeError: cart is undefined");
	expect(runTitle({ ...run, title: "WEB-APP-3Fx kept" })).toBe(
		"WEB-APP-3Fx kept",
	);
	expect(runTitle({ ...run, number: 4, title: "Add a counter" })).toBe(
		"Add a counter",
	);
	const { title: _, ...untitled } = run;
	expect(runTitle(untitled)).toBe("investigate-sentry-errors");
});

it("says where an MCP server runs", () => {
	expect(serverWhere({ url: "https://mcp.example.com", secret: "T" })).toBe(
		"https://mcp.example.com",
	);
	expect(serverWhere({ command: "npx db-mcp", secrets: ["DB"] })).toBe(
		"runs on this machine: npx db-mcp",
	);
});

it("reads an output's summary without its heading marks", () => {
	expect(outputHeadline("## Not done\nThe tests fail")).toBe(
		"Not done\nThe tests fail",
	);
	expect(outputHeadline("#\nA title")).toBe("A title");
	expect(outputHeadline("#hashtag")).toBe("#hashtag");
	expect(outputHeadline("Add a counter")).toBe("Add a counter");
});

it("writes a duration, under a second as <1s rather than 0s", () => {
	expect(duration(undefined)).toBe("—");
	expect(duration(23)).toBe("<1s");
	expect(duration(1_533)).toBe("2s");
	expect(duration(125_000)).toBe("2m 05s");
});

it("writes a duration in the unit its rounded value falls in", () => {
	expect(duration(499)).toBe("<1s");
	expect(duration(500)).toBe("1s");
	expect(duration(59_499)).toBe("59s");
	expect(duration(59_500)).toBe("1m 00s");
	expect(duration(3_599_499)).toBe("59m 59s");
	expect(duration(3_599_500)).toBe("1h 00m");
	expect(duration(5_400_000)).toBe("1h 30m");
});

it("says how long ago, in the unit its rounded value falls in", () => {
	const now = Date.parse("2026-11-20T12:00:00Z");
	const before = (seconds: number) =>
		new Date(now - seconds * 1000).toISOString();
	const at = (seconds: number) => ago(before(seconds), now);
	expect(at(0)).toBe("just now");
	expect(at(44.9)).toBe("just now");
	expect(at(45)).toBe("1m ago");
	expect(at(59 * 60 + 29)).toBe("59m ago");
	expect(at(59.5 * 60)).toBe("1h ago");
	expect(at(90 * 60)).toBe("2h ago");
	expect(at(23.4 * 3600)).toBe("23h ago");
	expect(at(23.9 * 3600)).toBe("1d ago");
	expect(at(6.4 * 86_400)).toBe("6d ago");
	// Seven days or more, rounded, is shown as the date, like any older time.
	expect(at(6.6 * 86_400)).toBe(dateTime(before(6.6 * 86_400)));
	expect(at(30 * 86_400)).toBe(dateTime(before(30 * 86_400)));
});

it("counts tokens in the unit their rounded value falls in", () => {
	expect(tokens(0)).toBe("0");
	expect(tokens(999)).toBe("999");
	expect(tokens(1000)).toBe("1.0k");
	expect(tokens(1_049)).toBe("1.0k");
	expect(tokens(1_050)).toBe("1.1k");
	expect(tokens(9_949)).toBe("9.9k");
	expect(tokens(9_950)).toBe("10k");
	expect(tokens(9_960)).toBe("10k");
	expect(tokens(10_000)).toBe("10k");
	expect(tokens(999_499)).toBe("999k");
	expect(tokens(999_500)).toBe("1.0M");
	expect(tokens(999_950)).toBe("1.0M");
	expect(tokens(1_000_000)).toBe("1.0M");
	expect(tokens(1_250_000)).toBe("1.3M");
});

it("writes an amount in dollars, under a cent as < $0.01", () => {
	expect(money(undefined)).toBe("—");
	expect(money(0)).toBe("$0.00");
	expect(money(0.0049)).toBe("< $0.01");
	expect(money(0.0099)).toBe("< $0.01");
	expect(money(0.01)).toBe("$0.01");
	expect(money(0.999)).toBe("$1.00");
	expect(money(12.345_6)).toBe("$12.35");
});
