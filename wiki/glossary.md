# Glossary

- **Factory**: the `openfabriq/` folder: `factory.yaml` plus agents and automations. Schema in [schema.ts](../packages/core/src/factory/schema.ts).
- **Agent**: an `agent.md` file: who does the work, with which model and runtime. See [runtime.ts](../packages/core/src/factory/runtime.ts).
- **Automation**: an `automation.md` file: when an agent runs (event, schedule), on what, and what it `can` do.
- **can**: the list of outputs the engine may apply for an automation ([can.ts](../packages/core/src/factory/can.ts)).
- **Output / proposal**: what an agent suggests (pull request, comment, label); applied by [outputs/apply.ts](../packages/runner/src/run/outputs/apply.ts).
- **Run**: one execution of an automation on a subject; recorded as a `RunRecord` ([journal.ts](../packages/runner/src/state/journal.ts)).
- **Subject**: the issue, pull request, Slack thread, etc. a run is about ([subject.ts](../packages/runner/src/run/subject.ts)).
- **Plan / apply**: preview and application of a factory change ([plan.ts](../packages/core/src/plan/plan.ts)).
- **Relay**: the Cloudflare Worker that holds service events ([relay.ts](../packages/relay/src/relay.ts)); see [integrations](areas/integrations.md).
- **Source / SourceKind**: where events come from: GitHub, `slack`, `linear`, `sentry`, `webhook`.
- **Studio**: the local web app ([studio](areas/studio.md)).
- **Wiki**: this kind of map, kept in `wiki/` when `wiki: true` ([wiki.ts](../packages/core/src/factory/wiki.ts)).
- **Learning**: weekly study of failed runs, proposing rule changes by pull request ([lessons.ts](../packages/runner/src/learning/lessons.ts)).
- **Runtime**: Claude Code (Agent SDK) or OpenCode (ACP) ([port.ts](../packages/runner/src/agent/port.ts)).
- **Maintainers**: people whose actions start the factory ([factory.yaml](../openfabriq/factory.yaml)).

## Sources

- packages/core/src/factory/schema.ts
- packages/core/src/factory/runtime.ts
- packages/core/src/factory/can.ts
- packages/core/src/factory/wiki.ts
- packages/core/src/plan/plan.ts
- packages/runner/src/run/outputs/apply.ts
- packages/runner/src/run/subject.ts
- packages/runner/src/state/journal.ts
- packages/runner/src/learning/lessons.ts
- packages/runner/src/agent/port.ts
- packages/relay/src/relay.ts
- openfabriq/factory.yaml
