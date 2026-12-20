# Built with

| Thing | Used for | Declared in |
|---|---|---|
| TypeScript (strict), Node 24+, ESM | all code | [package.json](../package.json), [tsconfig.base.json](../tsconfig.base.json) |
| pnpm workspaces | monorepo | [pnpm-workspace.yaml](../pnpm-workspace.yaml) |
| Biome | lint and format | [biome.json](../biome.json) |
| Vitest | tests | [vitest.config.ts](../vitest.config.ts) |
| Stryker | mutation tests on core | [stryker.config.json](../stryker.config.json) |
| Zod | schemas of the `openfabriq/` format | [core package.json](../packages/core/package.json) |
| Claude Agent SDK, ACP SDK (OpenCode) | agent runtimes | [runner package.json](../packages/runner/package.json) |
| `gh` CLI | all GitHub access | [gh.ts](../packages/runner/src/github/gh.ts) |
| Cloudflare Worker + Durable Object (or workerd, Docker, Caddy) | the relay | [wrangler.jsonc](../packages/relay/wrangler.jsonc), [workerd.capnp](../packages/relay/workerd.capnp) |
| Vite, React, Tailwind, assistant-ui, React Flow | the studio app | [studio package.json](../packages/studio/package.json) |
| Fumadocs (Next.js, static export) | documentation site | [docs package.json](../packages/docs/package.json) |
| HyperFrames | product video | [video package.json](../packages/video/hyperframes.json) |
| Docker, Compose | running the engine | [Dockerfile](../docker/Dockerfile), [docker-compose.yml](../docker-compose.yml) |

Storage is plain files under the user's `~/.openfabriq` (per-project state, run journals, secrets); the relay keeps events in its Durable Object.

## Sources

- package.json
- tsconfig.base.json
- pnpm-workspace.yaml
- biome.json
- vitest.config.ts
- stryker.config.json
- packages/core/package.json
- packages/runner/package.json
- packages/runner/src/github/gh.ts
- packages/relay/wrangler.jsonc
- packages/relay/workerd.capnp
- packages/studio/package.json
- packages/docs/package.json
- packages/video/hyperframes.json
- docker/Dockerfile
- docker-compose.yml
