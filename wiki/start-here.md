# Start here

openfabriq is an open source engine that runs a team of AI agents on a GitHub repository. The team (the *factory*) is described in an `openfabriq/` folder of the user's repository: agents triage issues, implement them, review pull requests. The engine runs on the user's machine or a team server, with their Claude Code (or OpenCode) and the logged-in `gh` CLI. Agents never write to GitHub: they propose outputs, the engine applies those the factory allows, and a person merges.

The commands are `openfabriq init | validate | plan | apply | start | run | status ...`: `plan` shows what a change would do, `apply` applies it, like Terraform.

This repository runs its own factory, in [openfabriq/](../openfabriq/factory.yaml).

## Five files to read first

1. [README.md](../README.md): what it is and the quickstart.
2. [CONTRIBUTING.md](../CONTRIBUTING.md): rules, commands, how to add an integration.
3. [packages/core/src/factory/schema.ts](../packages/core/src/factory/schema.ts): the format of `factory.yaml`.
4. [packages/runner/src/engine/engine.ts](../packages/runner/src/engine/engine.ts): the loop that watches events and starts runs.
5. [packages/runner/src/run/execute.ts](../packages/runner/src/run/execute.ts): what one run does from start to finish.

Next: [How it fits together](how-it-fits-together.md).

## Sources

- README.md
- CONTRIBUTING.md
- CLAUDE.md
- openfabriq/factory.yaml
- packages/core/src/factory/schema.ts
- packages/runner/src/engine/engine.ts
- packages/runner/src/run/execute.ts
