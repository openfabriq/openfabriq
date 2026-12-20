# Runs and agents

What it does: executes one run: a checkout, an agent in a sandbox, then the review and application of what the agent proposed.

## Main files

- [run/execute.ts](../../packages/runner/src/run/execute.ts): the run from start to finish; [preconditions.ts](../../packages/runner/src/run/preconditions.ts) (subject gone, review rounds reached…), [prompt.ts](../../packages/runner/src/run/prompt.ts), [launch.ts](../../packages/runner/src/run/launch.ts) (setup, secrets, launching), [subject.ts](../../packages/runner/src/run/subject.ts) (read the issue, PR, Slack thread… and the writer back to it), [record.ts](../../packages/runner/src/run/record.ts) (cost, outcome).
- [run/internal-review.ts](../../packages/runner/src/run/internal-review.ts), [judge.ts](../../packages/runner/src/run/judge.ts), [handoff.ts](../../packages/runner/src/run/handoff.ts): internal review rounds before a person takes over.
- [run/outputs/](../../packages/runner/src/run/outputs/apply.ts): `apply.ts` applies proposed outputs only if `can` allows, `review.ts` gates on checks, `publish.ts` publishes, `merge.ts` merges when conditions hold, `tools.ts` the tools agents use to propose.
- [agent/port.ts](../../packages/runner/src/agent/port.ts): the `AgentLauncher` port, limits (time, cost). Adapters: [claude.ts](../../packages/runner/src/agent/claude.ts) (Agent SDK, project settings only), [acp/](../../packages/runner/src/agent/acp/run.ts) and [opencode/](../../packages/runner/src/agent/opencode/opencode.ts) (OpenCode over ACP), [registry.ts](../../packages/runner/src/agent/registry.ts).
- [agent/sandbox.ts](../../packages/runner/src/agent/sandbox.ts), [guard.ts](../../packages/runner/src/agent/guard.ts), [env.ts](../../packages/runner/src/agent/env.ts): the sandbox, the guard on tool calls, the environment given to the agent.
- [workspace/](../../packages/runner/src/workspace/workspace.ts): git checkout per run ([git.ts](../../packages/runner/src/workspace/git.ts), [hardened-git.ts](../../packages/runner/src/workspace/hardened-git.ts), [diff.ts](../../packages/runner/src/workspace/diff.ts)).
- [chat/](../../packages/runner/src/chat/chat.ts): the studio's conversations with an agent.

## Rule

An agent never writes to GitHub; `outputs/` is the only place that does, filtered by `can`.

## Calls / called by

Called by the [engine](engine.md); uses [core](core.md) types and the [integrations'](integrations.md) writers.

## Sources

- packages/runner/src/run/execute.ts
- packages/runner/src/run/preconditions.ts
- packages/runner/src/run/prompt.ts
- packages/runner/src/run/launch.ts
- packages/runner/src/run/subject.ts
- packages/runner/src/run/record.ts
- packages/runner/src/run/internal-review.ts
- packages/runner/src/run/judge.ts
- packages/runner/src/run/handoff.ts
- packages/runner/src/run/outputs/apply.ts
- packages/runner/src/run/outputs/review.ts
- packages/runner/src/run/outputs/publish.ts
- packages/runner/src/run/outputs/merge.ts
- packages/runner/src/run/outputs/tools.ts
- packages/runner/src/agent/port.ts
- packages/runner/src/agent/claude.ts
- packages/runner/src/agent/acp/run.ts
- packages/runner/src/agent/opencode/opencode.ts
- packages/runner/src/agent/registry.ts
- packages/runner/src/agent/sandbox.ts
- packages/runner/src/agent/guard.ts
- packages/runner/src/agent/env.ts
- packages/runner/src/workspace/workspace.ts
- packages/runner/src/workspace/git.ts
- packages/runner/src/workspace/hardened-git.ts
- packages/runner/src/workspace/diff.ts
- packages/runner/src/chat/chat.ts
