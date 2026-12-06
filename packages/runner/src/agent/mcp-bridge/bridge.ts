// The agent's side of the bridge: a tiny stdio MCP server that relays to the engine's socket. It
// runs as `node -e`, so the bundled CLI needs no file of its own: argv[1] is the socket, and the
// token, sent first, comes in the environment.
export const BRIDGE_TOKEN_VARIABLE = "OPENFABRIQ_BRIDGE_TOKEN";

export const BRIDGE_CODE = `
const s = require("node:net").connect(process.argv[1]);
s.on("connect", () => {
	s.write(process.env.${BRIDGE_TOKEN_VARIABLE} + "\\n");
	process.stdin.pipe(s);
	s.pipe(process.stdout);
});
s.on("error", (e) => { process.stderr.write(String(e)); process.exit(1); });
s.on("close", () => process.exit(0));
`;
