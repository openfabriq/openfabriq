# Integrations and the relay

What it does: brings events from Slack, Linear, Sentry and webhooks to the engine, even while the machine sleeps. Each service has one folder in three packages, named like `SourceKind`: `slack`, `linear`, `sentry`, `webhook`.

```mermaid
flowchart LR
  S[Service] --> R[relay/src/integrations/name]
  R --> DO[(Durable Object, relay.ts)]
  E[engine] -->|engine token| DO
  E --> src[runner/src/sources/name]
  cli[cli connect name] --> R
```

## Where

- Relay: [index.ts](../../packages/relay/src/index.ts) (an `INTEGRATIONS` list), [relay.ts](../../packages/relay/src/relay.ts) (Durable Object), [integrations/](../../packages/relay/src/integrations/slack/routes.ts) (`routes.ts`, `signature.ts`, `durable.ts`), [shared/store.ts](../../packages/relay/src/shared/store.ts) (`RelayStore`). Self-hosting: [Caddyfile](../../packages/relay/Caddyfile), [Dockerfile](../../packages/relay/Dockerfile).
- Engine side: [sources/relay.ts](../../packages/runner/src/sources/relay.ts) polls the relay; [sources/slack/](../../packages/runner/src/sources/slack/client.ts), `linear/`, `sentry/`, `webhook/` hold clients, events that become runs and each source's `subject.ts`.
- CLI side: [commands/connect/](../../packages/cli/src/commands/connect/index.ts) (`slack.ts`, `linear.ts`, `sentry.ts`, `webhook.ts`, `relay.ts`, plus `github.ts`, `provider.ts`, `endpoint.ts`, `claude-gateway.ts`).

Steps to add one are in [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Sources

- packages/relay/src/index.ts
- packages/relay/src/relay.ts
- packages/relay/src/integrations/slack/routes.ts
- packages/relay/src/shared/store.ts
- packages/relay/Caddyfile
- packages/relay/Dockerfile
- packages/runner/src/sources/relay.ts
- packages/runner/src/sources/slack/client.ts
- packages/cli/src/commands/connect/index.ts
- CONTRIBUTING.md
