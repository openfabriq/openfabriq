import { type ChildProcess, spawn } from "node:child_process";
import { Readable, Writable } from "node:stream";
import {
	type ClientConnection,
	client,
	ndJsonStream,
	type RequestPermissionRequest,
	type RequestPermissionResponse,
	type SessionNotification,
} from "@agentclientprotocol/sdk";
import { announcedCalls } from "./permissions.js";

// An ACP agent in its own process, spoken to over stdio. What the process writes on stderr, often
// a crash's message, goes to `log` when there is one.

/** How a runtime starts its ACP agent: its profile builds this. */
export interface AcpCommand {
	command: string;
	args: string[];
	cwd: string;
	env: Record<string, string>;
}

export interface AcpProcess {
	connection: ClientConnection;
	/** Signals the agent's whole process group: its commands too. */
	kill: (signal: NodeJS.Signals) => void;
	/** Settles when the process has exited, with what its group wrote on stderr. */
	exited: Promise<void>;
}

/** Starts the agent and connects to it: the engine answers its permission requests and hears its updates. */
export function startAcp(
	command: AcpCommand,
	log: ((entry: object) => void) | undefined,
	handlers: {
		onUpdate: (notification: SessionNotification) => void;
		onPermission: (
			request: RequestPermissionRequest,
		) => RequestPermissionResponse;
	},
): AcpProcess {
	const child: ChildProcess = spawn(command.command, command.args, {
		cwd: command.cwd,
		env: command.env,
		stdio: ["pipe", "pipe", "pipe"],
		// Its own process group: the engine kills the agent and every command it started.
		detached: true,
	});
	const exited = new Promise<void>((resolve) => {
		// Its pipes close after it exits, with what its group still wrote: often a crash's message.
		// A command that left the group may hold them open: not for more than a second.
		child.once("close", () => resolve());
		child.once("exit", () => setTimeout(resolve, 1000).unref());
		child.once("error", (error) => {
			log?.({ error: String(error) });
			resolve();
		});
	});
	child.stderr?.on("data", (chunk: Buffer) =>
		log?.({ stderr: chunk.toString() }),
	);
	if (!child.stdin || !child.stdout) throw new Error("no stdio for the agent");
	const stream = ndJsonStream(
		Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
		Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
	);
	const calls = announcedCalls();
	const connection = client({ name: "openfabriq" })
		.onNotification("session/update", ({ params }) => {
			calls.note(params.update);
			handlers.onUpdate(params);
		})
		.onRequest("session/request_permission", ({ params }) =>
			handlers.onPermission(calls.complete(params)),
		)
		.connect(stream);
	// A process that ends closes the connection: requests still waiting fail at once.
	void exited.then(() =>
		connection.close(new Error("the agent's process exited")),
	);
	return {
		connection,
		kill: (signal) => {
			if (child.pid === undefined || child.exitCode !== null) return;
			try {
				process.kill(-child.pid, signal);
			} catch {}
		},
		exited,
	};
}
