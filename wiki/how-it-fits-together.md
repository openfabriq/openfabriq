# How it fits together

The architecture is hexagonal: [core](areas/core.md) knows neither GitHub, Claude nor the disk; the [runner](areas/engine.md) holds the adapters (`gh`, agent runtimes, storage).

```mermaid
flowchart LR
  GH[GitHub via gh] --> poll[github/poll.ts]
  Svc[Slack, Linear, Sentry, webhooks] --> Relay[relay Worker]
  Relay --> relaySrc[sources/relay.ts]
  poll --> engine[engine/engine.ts]
  relaySrc --> engine
  sched[engine/schedules.ts] --> engine
  engine --> queue[engine/queue.ts]
  queue --> execute[run/execute.ts]
  execute --> agent[agent runtime, sandboxed]
  agent --> outputs[run/outputs]
  outputs --> GH
  core[core: factory format, plan] --> engine
  studio[studio] -.reads.-> journal[(state/journal)]
  execute --> journal
```

## A job's journey

1. `openfabriq apply` loads and validates `openfabriq/` with [core](areas/core.md) and stores the applied factory per project (`state/projects.ts`).
2. `start` runs the engine, which polls GitHub, reads relayed events from the [relay](areas/integrations.md) and checks cron schedules. Events matching an automation (`matchingAutomations`) become queued runs.
3. A run ([runs and agents](areas/runs-and-agents.md)) prepares a workspace, launches the agent in a sandbox, collects its proposed outputs, filters them with the factory's `can` rules, optionally reviews them internally, and publishes them (pull request, comment, labels).
4. Every run is recorded in a journal; the [studio](areas/studio.md) reads it.

## Sources

- packages/runner/src/engine/engine.ts
- packages/runner/src/run/execute.ts
- packages/runner/src/github/poll.ts
- packages/runner/src/sources/relay.ts
- packages/runner/src/engine/queue.ts
- packages/runner/src/engine/schedules.ts
- packages/runner/src/state/projects.ts
- packages/relay/src/index.ts
- packages/core/src/match.ts
- CLAUDE.md
