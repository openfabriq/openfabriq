# Where things live

| Folder | What |
|---|---|
| `packages/core/` | the `openfabriq/` format: loading, validation, plan, cron, graph ([core](areas/core.md)) |
| `packages/runner/` | the local engine ([engine](areas/engine.md), [runs and agents](areas/runs-and-agents.md), [integrations](areas/integrations.md)) |
| `packages/studio/` | the local app: JSON server and React app ([studio](areas/studio.md)) |
| `packages/cli/` | the `openfabriq` command ([cli](areas/cli.md)) |
| `packages/relay/` | Cloudflare Worker the user deploys for webhooks and OAuth ([integrations](areas/integrations.md)) |
| `packages/docs/` | documentation site (Fumadocs, English) |
| `packages/video/` | product video, not a pnpm package |
| `e2e/` | end-to-end tests: real relay, built CLI, engine |
| `examples/` | example factories `00-at-a-glance` to `28-mixed-models`, also the site's templates |
| `fixtures/` | valid and invalid factories for tests |
| `openfabriq/` | this repository's own factory (delivery, docs, qa, triage) |
| `docker/`, `docker-compose.yml` | the engine's image |
| `packaging/` | Homebrew formula |
| `wiki/` | this wiki |

Each package has `src/` and `test/` side by side; the studio app is in `packages/studio/app/src` with `features/<page>/`.

## Sources

- CLAUDE.md
- pnpm-workspace.yaml
- openfabriq/factory.yaml
- packages/studio/README.md
- e2e/README.md
