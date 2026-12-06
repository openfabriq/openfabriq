import { expect, it } from "vitest";
import {
	agentSandbox,
	loopbackModelHost,
	otherRuns,
} from "../../src/agent/sandbox.js";

const paths = {
	cwd: "/w",
	temp: "/t",
	engineSecrets: ["/e/secrets.json"],
	hidden: ["/e/projects/a/b/worktrees/other", "/tmp/claude-501/-other"],
	git: "/e/projects/a/b/repo/.git",
	refs: ["/e/projects/a/b/repo/.git/refs/remotes"],
};

it("the agent's whole process writes its worktree, its temp and the shared git folder, and reads no secret nor any runtime's machine settings", () => {
	expect(
		agentSandbox({
			...paths,
			network: ["example.com"],
			modelHosts: ["api.mistral.ai"],
		}),
	).toEqual({
		network: {
			// The run's sites, and the host of its model: the runtime calls it from inside.
			allowedDomains: ["example.com", "api.mistral.ai"],
			deniedDomains: [],
			allowLocalBinding: true,
			allowUnixSockets: ["/t"],
		},
		filesystem: {
			denyRead: [
				"/e/secrets.json",
				"~/.ssh",
				"~/.config/gh",
				"~/.aws",
				"~/.claude/.credentials.json",
				"~/Library/Keychains",
				"~/.claude",
				"~/.config/opencode",
				"~/.local/share/opencode",
				"~/.codex",
				"/Library/Application Support/opencode",
				"/etc/opencode",
				"/e/projects/a/b/worktrees/other",
				"/tmp/claude-501/-other",
			],
			allowWrite: ["/w", "/t", "/e/projects/a/b/repo/.git"],
			// It commits, but never moves origin's refs nor changes the clone's config.
			denyWrite: ["/e/projects/a/b/repo/.git/refs/remotes"],
		},
	});
});

it("an agent with any network reaches any site, its model's included", () => {
	expect(
		agentSandbox({ ...paths, network: "any", modelHosts: ["api.mistral.ai"] })
			.network.allowedDomains,
	).toEqual(["*"]);
});

it("on Linux the agent opens any Unix socket, the machine's hidden, as an agent's shell does", () => {
	const sandbox = agentSandbox({
		...paths,
		network: [],
		modelHosts: [],
		sockets: ["/run", "/tmp/ssh-x"],
	});
	expect(sandbox.network.allowAllUnixSockets).toBe(true);
	expect(sandbox.filesystem.denyRead.slice(-2)).toEqual(["/run", "/tmp/ssh-x"]);
});

it("refuses a model on the machine's loopback on Linux, where the sandbox cannot reach it", () => {
	for (const host of [
		"localhost",
		"127.0.0.1",
		"127.1.2.3",
		"::1",
		"[::1]",
		"llm.localhost",
	])
		expect(loopbackModelHost([host], "linux")).toBe(
			`the model's host ${host} is this machine's loopback, which the agent's sandbox cannot reach on Linux: serve the model on another address of the machine, or a host name`,
		);
	expect(
		loopbackModelHost(["api.mistral.ai", "10.0.0.5"], "linux"),
	).toBeUndefined();
	expect(loopbackModelHost(["localhost"], "darwin")).toBeUndefined();
});

it("hides the other projects, every run's records and the other worktrees of the agent's own project", () => {
	const tree: Record<string, string[]> = {
		"/p": ["acme", "other"],
		"/p/acme": ["app", "site"],
		"/p/other": ["lib"],
		"/p/acme/app": ["repo", "factory", "runs", "worktrees"],
		"/p/acme/app/worktrees": ["run-1", "run-2"],
	};
	const list = (dir: string) => {
		const found = tree[dir];
		if (!found) throw new Error("ENOENT");
		return found;
	};
	expect(otherRuns("/p/acme/app/worktrees/run-1", "/p", list)).toEqual([
		"/p/acme/app/runs",
		"/p/acme/app/worktrees/run-2",
		"/p/acme/site",
		"/p/other/lib",
	]);
});
