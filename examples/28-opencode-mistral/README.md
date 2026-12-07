# 28: OpenCode with a Mistral model

The quickstart's flow on a model of another provider. A maintainer adds the `ready-for-agent` label to an issue; the implementer, a Mistral model run by OpenCode, writes the change; a reviewer on Claude Code reads it before the pull request opens; a human reviews and merges. A review that requests changes, a conflict or a maintainer's comment that mentions `@openfabriq` sends the implementer back to its pull request.

`runtime: opencode` in `factory.yaml` runs every agent with OpenCode, and `model` names the provider, then its model. The reviewer sets its own `runtime` and `model`: one agent can run elsewhere than the factory. The engine's guarantees stay the same on both: no GitHub credential for the agents, only the outputs of `can` reach GitHub, the sandbox, the checks and the limits.

## What this factory does

<img src="workflow.png" width="1382" alt="An issue labeled ready-for-agent goes to the implementer, on a Mistral model, whose change the reviewer, on Claude Code, reads before the pull request opens. Requested changes, a conflict, or a maintainer's comment that mentions @openfabriq send the implementer back to its pull request.">

## Tree

```
openfabriq/
├── factory.yaml                                runtime: opencode, model: mistral/…
├── agents/
│   ├── implementer/agent.md                    turns an issue into a pull request
│   └── reviewer/agent.md                       runtime: claude-code, reads the change first
└── automations/
    ├── implement-ready-issues/automation.md    when: issue.labeled ready-for-agent
    ├── rework-pull-requests/automation.md      when: pull_request.changes_requested
    └── resolve-conflicts/automation.md         when: pull_request.conflicted
```

## Make it yours

1. Install OpenCode at the version the engine was tried on: `npm install -g opencode-ai@1.19.6`. `openfabriq doctor` checks it.
2. Give the engine a Mistral key of its own, with a spending limit in Mistral's console: `openfabriq connect provider mistral`. On a server, `OPENFABRIQ_PROVIDER_MISTRAL_API_KEY` in the engine's environment does the same.
3. Copy the `openfabriq/` folder to the root of your repository. In `factory.yaml`, replace `repository` and `maintainers`, and set `setup` and the `test` command to your project's own.
4. Another provider works the same way: `model: openai/…`, `deepseek/…`, `openrouter/…`, after `openfabriq connect provider <id>`. A model on your own server (Ollama, vLLM, LM Studio): `openfabriq connect endpoint`. To keep every agent on Mistral, remove `runtime` and `model` from the reviewer.
5. Run `openfabriq validate`, then `openfabriq plan`: among the security changes, it says the agents' prompts and code now go to Mistral, and what changes with OpenCode for the cost and the key.
6. Run `openfabriq apply`, then `openfabriq start`, and add the `ready-for-agent` label to an issue.

Try the model on this one automation, with low limits, before you move more of the factory: an agent loops for minutes, and smaller models often lose the thread.
