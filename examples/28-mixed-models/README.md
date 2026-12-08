# 28: Mixed models and runtimes

Three providers on two runtimes, each agent on the model that suits its work. A new issue goes to the triage agent, a Mistral model run by OpenCode; once it adds `ready-for-agent`, the implementer, on Claude Code, writes the change; a reviewer on an OpenAI model, through OpenCode, reads it before the pull request opens; a human reviews and merges. A review that requests changes, a conflict or a maintainer's comment that mentions `@openfabriq` sends the implementer back to its pull request.

`runtime: opencode` in `factory.yaml` runs the agents with OpenCode, and `model` names the provider, then its model. An agent sets its own `runtime` and `model` to run elsewhere: the implementer is on Claude Code, with your Claude plan. A reviewer without a `runtime` runs where the agent it reviews does, so the reviewer names `opencode` to stay there. The engine's guarantees stay the same everywhere: no GitHub credential for the agents, only the outputs of `can` reach GitHub, the sandbox, the checks and the limits.

## What this factory does

<img src="workflow.png" width="1435" alt="A new issue goes to triage, on Mistral, which labels it ready-for-agent; the implementer, on Claude Code, writes the change, which the reviewer, on an OpenAI model, reads before the pull request opens. Requested changes, a conflict, or a maintainer's comment that mentions @openfabriq send the implementer back to its pull request.">

## Tree

```
openfabriq/
├── factory.yaml                                runtime: opencode, model: mistral/…
├── agents/
│   ├── triage/agent.md                         on the factory's model, Mistral
│   ├── implementer/agent.md                    runtime: claude-code, model: sonnet
│   └── reviewer/agent.md                       runtime: opencode, model: openai/…
└── automations/
    ├── triage-issues/automation.md             when: issue.opened
    ├── implement-ready-issues/automation.md    when: issue.labeled ready-for-agent
    ├── rework-pull-requests/automation.md      when: pull_request.changes_requested
    └── resolve-conflicts/automation.md         when: pull_request.conflicted
```

## Make it yours

1. Install OpenCode at the version the engine was tried on: `npm install -g opencode-ai@1.19.6`, and Claude Code, logged in. `openfabriq doctor` checks both.
2. Give the engine a key of its own for each provider on OpenCode, with a spending limit at the provider: `openfabriq connect provider mistral`, then `openfabriq connect provider openai`. On a server, `OPENFABRIQ_PROVIDER_MISTRAL_API_KEY` and `OPENFABRIQ_PROVIDER_OPENAI_API_KEY` in the engine's environment do the same. OpenCode uses a provider's key, billed per token; only Claude Code runs on a subscription.
3. Copy the `openfabriq/` folder to the root of your repository. In `factory.yaml`, replace `repository` and `maintainers`, and set `setup` and the `test` command to your project's own.
4. Pick each agent's model: `anthropic/…`, `deepseek/…`, `openrouter/…` work the same way after `openfabriq connect provider <id>`, and a model on your own server (Ollama, vLLM, LM Studio) after `openfabriq connect endpoint`. To keep every agent on one provider, remove `runtime` and `model` from the agents.
5. Run `openfabriq validate`, then `openfabriq plan`: among the security changes, it names each provider the agents' prompts and code go to, and what changes with OpenCode for the cost and the keys.
6. Run `openfabriq apply`, then `openfabriq start`, and open an issue.

Try a model on one automation, with low limits, before you move more of the factory to it: an agent loops for minutes, and smaller models often lose the thread.
