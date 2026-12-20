# Engine

What it does: the long-running loop of `openfabriq start`. It watches GitHub and the relay, checks schedules, decides which automations run, and keeps state on disk.

## Main files

- [engine/engine.ts](../../packages/runner/src/engine/engine.ts): `startEngine`, the tick loop; also applies merged rules from learning.
- [engine/scheduler.ts](../../packages/runner/src/engine/scheduler.ts): at most four runs at once across projects; [queue.ts](../../packages/runner/src/engine/queue.ts): a `QueuedRun`.
- [engine/schedules.ts](../../packages/runner/src/engine/schedules.ts): cron-due runs; [requests.ts](../../packages/runner/src/engine/requests.ts): manual runs asked by `run` or the studio; [relay-events.ts](../../packages/runner/src/engine/relay-events.ts): events from the relay.
- [engine/provenance.ts](../../packages/runner/src/engine/provenance.ts): who opened or labeled a subject, so untrusted people do not start runs; [cursors.ts](../../packages/runner/src/engine/cursors.ts): where polling left off.
- [github/](../../packages/runner/src/github/github.ts): the `GitHub` port; [gh.ts](../../packages/runner/src/github/gh.ts) runs the `gh` CLI, [poll.ts](../../packages/runner/src/github/poll.ts) turns changes into events, [write-queue.ts](../../packages/runner/src/github/write-queue.ts) serializes writes, [app.ts](../../packages/runner/src/github/app.ts) the team's GitHub App, [markers.ts](../../packages/runner/src/github/markers.ts) hidden markers in comments.
- [state/](../../packages/runner/src/state/projects.ts): per-project applied factory, [journal.ts](../../packages/runner/src/state/journal.ts) and [run-journal.ts](../../packages/runner/src/state/run-journal.ts) (run records, `runs.jsonl`), [secrets.ts](../../packages/runner/src/state/secrets.ts).
- [learning/](../../packages/runner/src/learning/failures.ts): the weekly study of failed runs ([batch.ts](../../packages/runner/src/learning/batch.ts), [lessons.ts](../../packages/runner/src/learning/lessons.ts)); once a person merges an improvement, [apply.ts](../../packages/runner/src/learning/apply.ts) applies the rule.
- [workspace/wiki.ts](../../packages/runner/src/workspace/wiki.ts): the wiki as the studio and chat read it.

## Calls / called by

Calls [core](core.md) and hands runs to [runs and agents](runs-and-agents.md); fed by [integrations](integrations.md). Started by the [CLI](cli.md).

## Sources

- packages/runner/src/engine/engine.ts
- packages/runner/src/engine/scheduler.ts
- packages/runner/src/engine/queue.ts
- packages/runner/src/engine/schedules.ts
- packages/runner/src/engine/requests.ts
- packages/runner/src/engine/relay-events.ts
- packages/runner/src/engine/provenance.ts
- packages/runner/src/engine/cursors.ts
- packages/runner/src/github/github.ts
- packages/runner/src/github/gh.ts
- packages/runner/src/github/poll.ts
- packages/runner/src/github/write-queue.ts
- packages/runner/src/github/app.ts
- packages/runner/src/github/markers.ts
- packages/runner/src/state/projects.ts
- packages/runner/src/state/journal.ts
- packages/runner/src/state/run-journal.ts
- packages/runner/src/state/secrets.ts
- packages/runner/src/learning/failures.ts
- packages/runner/src/learning/batch.ts
- packages/runner/src/learning/lessons.ts
- packages/runner/src/learning/apply.ts
- packages/runner/src/workspace/wiki.ts
