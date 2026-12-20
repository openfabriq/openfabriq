# Ways in

**CLI commands** ([cli.md](areas/cli.md)): dispatched in [index.ts](../packages/cli/src/index.ts): `init`, `validate`, `doctor`, `plan`/`apply` ([apply/index.ts](../packages/cli/src/commands/apply/index.ts)), `start` ([start/index.ts](../packages/cli/src/commands/start/index.ts)), `run`, `status`, `mcp`, `connect <service>`, `deploy coolify`, `secret`, `skill`, `update`.

**Engine**: `startEngine` in [engine.ts](../packages/runner/src/engine/engine.ts) ticks every 60 s: GitHub polling, relay events, schedules, manual run requests ([requests.ts](../packages/runner/src/engine/requests.ts)).

**Studio API**: all routes in [routes.ts](../packages/studio/src/routes.ts), served by [server.ts](../packages/studio/src/server.ts).

**Relay Worker**: the `fetch` handler in [index.ts](../packages/relay/src/index.ts); `/hooks/...` is open to the Internet (signature-checked), engine routes need the engine's token. Each integration exports `hookRoutes` and `engineRoutes` ([routes.ts](../packages/relay/src/routes.ts)).

**Library entry points**: [core index](../packages/core/src/index.ts), [runner index](../packages/runner/src/index.ts).

**Docs and package build**: [package.ts](../packages/cli/scripts/package.ts) builds the npm package.

## Sources

- packages/cli/src/index.ts
- packages/cli/src/commands/apply/index.ts
- packages/cli/src/commands/start/index.ts
- packages/runner/src/engine/engine.ts
- packages/runner/src/engine/requests.ts
- packages/studio/src/routes.ts
- packages/studio/src/server.ts
- packages/relay/src/index.ts
- packages/relay/src/routes.ts
- packages/core/src/index.ts
- packages/runner/src/index.ts
- packages/cli/scripts/package.ts
