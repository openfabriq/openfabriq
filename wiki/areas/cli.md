# CLI

What it does: the `openfabriq` command. Plain Node `parseArgs`, `@clack/prompts` for prompts.

## Main files

- [index.ts](../../packages/cli/src/index.ts): usage text and dispatch; [args.ts](../../packages/cli/src/args.ts), [ui.ts](../../packages/cli/src/ui.ts), [prompts.ts](../../packages/cli/src/prompts.ts).
- [commands/apply/](../../packages/cli/src/commands/apply/index.ts): `plan` and `apply` (labels on GitHub, then the machine runs the factory).
- [commands/start/](../../packages/cli/src/commands/start/index.ts): engine plus studio; [preflight.ts](../../packages/cli/src/commands/start/preflight.ts), [connections.ts](../../packages/cli/src/commands/start/connections.ts).
- [init.ts](../../packages/cli/src/commands/init.ts) (conversation with the agent, or copy an example), [validate.ts](../../packages/cli/src/commands/validate.ts), [doctor.ts](../../packages/cli/src/commands/doctor.ts), [run.ts](../../packages/cli/src/commands/run.ts), [status.ts](../../packages/cli/src/commands/status.ts), [mcp.ts](../../packages/cli/src/commands/mcp.ts), [secret.ts](../../packages/cli/src/commands/secret.ts), [skill.ts](../../packages/cli/src/commands/skill.ts), [update.ts](../../packages/cli/src/commands/update.ts).
- [commands/connect/](../../packages/cli/src/commands/connect/index.ts), [deploy/coolify.ts](../../packages/cli/src/commands/deploy/coolify.ts).
- [plugin/](../../packages/cli/plugin) and [scripts/package.ts](../../packages/cli/scripts/package.ts): the engine's plugin and the npm package build.

## Sources

- packages/cli/src/index.ts
- packages/cli/src/args.ts
- packages/cli/src/ui.ts
- packages/cli/src/prompts.ts
- packages/cli/src/commands/apply/index.ts
- packages/cli/src/commands/start/index.ts
- packages/cli/src/commands/start/preflight.ts
- packages/cli/src/commands/start/connections.ts
- packages/cli/src/commands/init.ts
- packages/cli/src/commands/validate.ts
- packages/cli/src/commands/doctor.ts
- packages/cli/src/commands/run.ts
- packages/cli/src/commands/status.ts
- packages/cli/src/commands/mcp.ts
- packages/cli/src/commands/secret.ts
- packages/cli/src/commands/skill.ts
- packages/cli/src/commands/update.ts
- packages/cli/src/commands/connect/index.ts
- packages/cli/src/commands/deploy/coolify.ts
- packages/cli/scripts/package.ts
