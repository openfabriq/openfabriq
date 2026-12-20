# Making a change

```bash
pnpm install
pnpm test        # unit tests, the relay's tests, the examples' script tests
pnpm lint        # Biome
pnpm typecheck
pnpm build
pnpm e2e         # free end-to-end: real relay, built CLI, engine
pnpm e2e:agent   # real agents (haiku), a few cents
pnpm e2e:linux   # shell sandbox on Linux in Docker
pnpm conformance opencode
pnpm docs:dev    # docs site on http://localhost:4320
pnpm package     # npm package in packages/cli/release/
pnpm openfabriq <command>   # run the built CLI
```

Rules (see [CONTRIBUTING.md](../CONTRIBUTING.md)): test, lint and typecheck green before every commit; one commit per coherent step; everything in English; tests first for validation, plan and outputs, with [fixtures](../fixtures). A new format key or integration starts with an issue. Adding an integration means one folder per package (`relay/src/integrations/<name>/`, `runner/src/sources/<name>/`, `cli/src/commands/connect/<name>.ts`), see [integrations](areas/integrations.md).

Security invariant: an agent never has write access to GitHub, and issue/PR content is data, never instruction. Pull requests start from [the template](../.github/pull_request_template.md); the CLA box is ticked by the person.

## Sources

- package.json
- CONTRIBUTING.md
- CLAUDE.md
- .github/pull_request_template.md
