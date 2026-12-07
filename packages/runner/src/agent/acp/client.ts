import { type ChildProcess, spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { Readable, Writable } from "node:stream";
import {
	type AnyMessage,
	type ClientConnection,
	client,
	ndJsonStream,
	type RequestPermissionRequest,
	type RequestPermissionResponse,
	type SessionNotification,
	type Stream,
} from "@agentclientprotocol/sdk";

// An ACP agent in its own process, spoken to over stdio. Every message, both ways, goes to the
// run's transcript when there is one, with what the process writes on stderr.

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
	/** Settles when the process has exited and its transcript is written. */
	exited: Promise<void>;
}

/** Each message as one JSON line: `out` from the engine, `in` from the agent. */
function logged(stream: Stream, record: (entry: object) => void): Stream {
	const log = (dir: "in" | "out", msg: AnyMessage) => record({ dir, msg });
	const writer = stream.writable.getWriter();
	return {
		readable: stream.readable.pipeThrough(
			new TransformStream<AnyMessage, AnyMessage>({
				transform(msg, out) {
					log("in", msg);
					out.enqueue(msg);
				},
			}),
		),
		writable: new WritableStream<AnyMessage>({
			write(msg) {
				log("out", msg);
				return writer.write(msg);
			},
			close: () => writer.close(),
			abort: (reason) => writer.abort(reason),
		}),
	};
}

/** Starts the agent and connects to it: the engine answers its permission requests and hears its updates. */
export function startAcp(
	command: AcpCommand,
	transcript: string | undefined,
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
	// One stream for the whole process: ACP sends an update per chunk of text.
	const log = transcript
		? createWriteStream(transcript, { flags: "a" })
		: undefined;
	log?.on("error", () => {});
	const record = (entry: object) => {
		if (log && !log.writableEnded) log.write(`${JSON.stringify(entry)}\n`);
	};
	const exited = new Promise<void>((resolve) => {
		const done = () =>
			log && !log.writableEnded ? log.end(resolve) : resolve();
		// Its pipes close after it exits, with what its group still wrote: often a crash's message.
		// A command that left the group may hold them open: not for more than a second.
		child.once("close", done);
		child.once("exit", () => setTimeout(done, 1000).unref());
		child.once("error", (error) => {
			record({ error: String(error) });
			done();
		});
	});
	child.stderr?.on("data", (chunk: Buffer) =>
		record({ stderr: chunk.toString() }),
	);
	if (!child.stdin || !child.stdout) throw new Error("no stdio for the agent");
	const stream = ndJsonStream(
		Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
		Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
	);
	const connection = client({ name: "openfabriq" })
		.onNotification("session/update", ({ params }) => handlers.onUpdate(params))
		.onRequest("session/request_permission", ({ params }) =>
			handlers.onPermission(params),
		)
		.connect(log ? logged(stream, record) : stream);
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
