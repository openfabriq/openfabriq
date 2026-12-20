# Studio

What it does: the local app served with `openfabriq start` on 127.0.0.1:4310. A JSON server (read-only, except the protected chat routes, buttons asking the engine for a run of the wiki or of learning, and sign-in) and a Vite + React app.

## Main files

- [server.ts](../../packages/studio/src/server.ts), [routes.ts](../../packages/studio/src/routes.ts): every API route in one place; [http/](../../packages/studio/src/http/match-path.ts) helpers; [access/](../../packages/studio/src/access/guard.ts): sign-in with GitHub and session guard.
- One folder per feature in `src/`: `board/` (Waiting, Working, Needs you, Done), `agents/`, `runs/`, `metrics/`, `workflow/`, `learning/`, `wiki/`, `settings/`, `chat/`, `subjects/`, `connector/` (OAuth for external MCP clients).
- The app: [app/src/shell/](../../packages/studio/app/src/shell/AppShell.tsx) and `app/src/features/<page>/` (agents, board, chat, learning, overview, run-detail, runs, settings, wiki, workflow), with pure logic beside components.

It reads the [engine's](engine.md) state through the runner's exports and the [core](core.md) factory.

## Sources

- packages/studio/src/server.ts
- packages/studio/src/routes.ts
- packages/studio/src/http/match-path.ts
- packages/studio/src/access/guard.ts
- packages/studio/src/wiki/wiki.ts
- packages/studio/app/src/shell/AppShell.tsx
- packages/studio/README.md
