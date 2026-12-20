# Core: the `openfabriq/` format

What it does: reads the `openfabriq/` folder, validates it with Zod, and turns it into a typed `Factory`. It also computes the plan (what `apply` would change), parses cron schedules and builds the workflow graph. It depends on no I/O adapter.

## Main files

- [factory/schema.ts](../../packages/core/src/factory/schema.ts): Zod schemas of `factory.yaml`, `agent.md`, `automation.md`.
- [factory/load.ts](../../packages/core/src/factory/load.ts), [files.ts](../../packages/core/src/factory/files.ts): reading and validating the folder; [to-factory.ts](../../packages/core/src/factory/to-factory.ts) builds the result, typed in [types.ts](../../packages/core/src/factory/types.ts).
- [factory/can.ts](../../packages/core/src/factory/can.ts): parses an automation's `can` list (the permissions the engine grants an agent's proposed outputs, with merge conditions).
- [factory/agent-rules.ts](../../packages/core/src/factory/agent-rules.ts), [automation-rules.ts](../../packages/core/src/factory/automation-rules.ts), [factory-rules.ts](../../packages/core/src/factory/factory-rules.ts): cross-checks beyond the schema.
- [factory/runtime.ts](../../packages/core/src/factory/runtime.ts): which runtime (Claude Code or OpenCode) and model run each agent.
- [factory/network.ts](../../packages/core/src/factory/network.ts), [env.ts](../../packages/core/src/factory/env.ts), [scripts.ts](../../packages/core/src/factory/scripts.ts), [imported.ts](../../packages/core/src/factory/imported.ts) (pinned imported skills), [wiki.ts](../../packages/core/src/factory/wiki.ts), [learning.ts](../../packages/core/src/factory/learning.ts), [answer-mentions.ts](../../packages/core/src/factory/answer-mentions.ts): the native keys.
- [match.ts](../../packages/core/src/match.ts): which automations an event starts.
- [plan/plan.ts](../../packages/core/src/plan/plan.ts), [format.ts](../../packages/core/src/plan/format.ts), [plan/topics/](../../packages/core/src/plan/topics/topic.ts): the plan, security first, split by topic (powers, gates, files, machine, runtime, settings).
- [cron/](../../packages/core/src/cron/parse.ts): schedule parsing; [graph.ts](../../packages/core/src/graph.ts): workflow graph; [vocabulary.ts](../../packages/core/src/vocabulary.ts): the shared words (actions, labels, events).

## Used by

[Engine](engine.md), [CLI](cli.md) (`validate`, `plan`, `apply`) and [studio](studio.md). Tests use [fixtures/](../../fixtures).

## Sources

- packages/core/src/factory/schema.ts
- packages/core/src/factory/load.ts
- packages/core/src/factory/files.ts
- packages/core/src/factory/to-factory.ts
- packages/core/src/factory/types.ts
- packages/core/src/factory/can.ts
- packages/core/src/factory/agent-rules.ts
- packages/core/src/factory/automation-rules.ts
- packages/core/src/factory/factory-rules.ts
- packages/core/src/factory/runtime.ts
- packages/core/src/factory/network.ts
- packages/core/src/factory/env.ts
- packages/core/src/factory/scripts.ts
- packages/core/src/factory/imported.ts
- packages/core/src/factory/wiki.ts
- packages/core/src/factory/learning.ts
- packages/core/src/factory/answer-mentions.ts
- packages/core/src/match.ts
- packages/core/src/plan/plan.ts
- packages/core/src/plan/format.ts
- packages/core/src/plan/topics/topic.ts
- packages/core/src/cron/parse.ts
- packages/core/src/graph.ts
- packages/core/src/vocabulary.ts
