All notable changes to openfabriq are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.4.0] - 2026-12-23

### Added

- The bottom of the studio's sidebar shows the version of openfabriq that `start` runs, so you can see an update reached a server.
- Assistants connected over MCP can now hand the factory work: `run_automation` asks for a run and `create_request` opens an issue, optionally with a label that starts an automation. Only a maintainer can use them through the studio, and `mcp_writes: false` in `factory.yaml` turns both off.
- `openfabriq login <studio>` connects this machine to your team's studio, so `openfabriq mcp` reaches it; `openfabriq logout` forgets it. `openfabriq mcp setup` adds the server to Claude Code and OpenCode.
- `openfabriq init --example` with a name that is close to an example, such as `sdlc`, now says `Did you mean "02-sdlc"?` instead of listing every example.

### Changed

- A scheduled run, or one that follows a merge, of an automation that opens pull requests now waits while a pull request it opened is still open. The run is skipped and says which pull request. The next run starts once it is merged or closed. Runs you ask for are never held.
- `openfabriq run` is refused while the same automation on the same subject is already asked, queued or running, so asking twice costs one run.
- `openfabriq --help` now lists `run wiki`, `connect github env` and `--help`, and `openfabriq connect` lists `github token` and `github env`.
- A mistyped option, as in `openfabriq plan --yse`, now says `Unknown option '--yse': try "--help" to see the valid options`.

### Fixed

- The studio board shows one card for each automation that runs on the whole repository, such as the wiki and learning, instead of merging them into one.
- `openfabriq mcp setup` leaves Claude Code alone when a claude.ai connector named `openfabriq` already reaches the studio.
- The studio rounds times and token counts into the right unit: `1h ago` instead of `60m ago`, and `10k` or `1.0M` instead of `9.9k` or `1000k`.

## [0.3.0] - 2026-12-09

### Added

- Learning: set `learning: true` in `factory.yaml` and the factory studies its failed work each week (Monday 08:00, or your own `schedule`). It proposes a rule by pull request, as a sentence in a skill, an `agent.md` or an `automation.md`. Once you merge it, the engine applies that rule on its own. `openfabriq run learning` runs a batch now, and the studio has a Learning page, a page per lesson and a "Run learning now" button.
- The studio's factory settings page has an "Answer mentions" row. It says which agents answer a maintainer's `@openfabriq` on pull requests and issues, or that the answer is off, or that nobody answers.
- Agents, the wiki, learning and the studio chat can run on OpenCode, with the model of any provider or of your own server, besides Claude Code. Set `runtime: opencode` and `model: provider/model` in `factory.yaml` or in an `agent.md`. `openfabriq connect provider` and `openfabriq connect endpoint` set up the model, and the studio shows each agent's runtime and model. Example 28 mixes three providers on two runtimes. OpenCode keeps the provider's key in its process, within reach of the agent's shell, as `plan` says: give the factory a key of its own, with a spending limit at the provider.
- `openfabriq connect claude-gateway --url …` (or `OPENFABRIQ_CLAUDE_GATEWAY_URL`) sends a Claude Code factory's requests through a gateway you run, for audit or routing. Without a key of its own, the gateway receives the Claude login or API key. The address is `https`, or `http` to this machine.

### Changed

- The studio's "Human interventions" also counts what a person did on the factory's pull requests: a maintainer's comment that started a run (such as `@openfabriq fix the conflicts`), a maintainer's review asking for changes, and pull requests a person closed without a merge. Before, it counted only handoffs, failed runs and refused outputs, so it stayed at zero on a factory whose runs all succeeded. Autonomy follows: a run on a pull request a person stepped in on no longer counts as needing nobody.
- The engine's saved tokens now live in `~/.openfabriq/secrets/engine_secrets.json`, a folder no agent sandbox can see. The old `secrets.json` is moved there the first time a newer version reads it, so restart `openfabriq start` right after you update, before any other `openfabriq` command.
- The studio shows relative times as `5m ago`, `3h ago` and `2d ago`.
- A mistyped command, as in `openfabriq valdiate`, now starts with `unknown command "valdiate". Did you mean "validate"?` before the usage. The exit code is still 1.
- `validate` suggests the closest name when `checks` lists a command that does not exist. Suggestions also catch two swapped letters, such as `tset` for `test`.

### Fixed

- Runs now use Claude Code's login when it is kept under a custom `CLAUDE_CONFIG_DIR`. Before, `doctor` and `start` said Claude was ready, but every run failed with "Not logged in". Agents cannot read that login's `.credentials.json` either.
- A typo under `limits` in `factory.yaml` is reported as `limits: unknown key "usd_per_runs". Did you mean "usd_per_run"?`, like the other keys, instead of a raw `Unrecognized key` message.
- The studio shows a duration under half a second as "<1s" instead of "0s", so a run's log no longer reads as if nothing happened at each step.
- An agent can no longer write outside its workspace through a link in the repository that points to a file or folder that does not exist yet. The write is refused. Writing a new file inside the workspace still works.
- An agent can no longer write outside its workspace through a path such as `deep/../x`, where `deep` is a link to a folder outside. The engine now checks the path the system opens, links followed.

### Security

- Patched versions of dependencies with a security advisory: cross-spawn, DOMPurify, minimatch, node-forge and qs.

## [0.2.0] - 2026-11-23

### Added

- `openfabriq skill add`, `skill update` and `skill remove` import a public skill from GitHub into `openfabriq/` as plain files, declared in a new `skills` key of `factory.yaml` and pinned to its commit in `openfabriq/imported-skills.json`. `validate` refuses any gap between the three, and `doctor` says when an imported skill was edited since its import or has a newer version.

### Changed

- `validate`, and so `apply`, refuse a skill of the factory whose `SKILL.md` has `allowed-tools`: a skill would grant itself tools, while the agent's `tools` say what it may use. Remove the field, and add what the agent needs to its `tools`, before you upgrade.
- Agents may read the files beside a skill's `SKILL.md`, such as its references and scripts. They were refused them until now.

### Fixed

- The studio's chat message box now has a stable name, "Message", so a screen reader announces it the same way whatever suggestion the placeholder shows.
- A schedule of `*/1 * * * *` now reads "every minute" in `plan` and the studio, instead of "every 1 minutes".

## [0.1.6] - 2026-11-17

### Changed

- The npm package lists keywords (`claude-code`, `ai-agents`, `github-automation`, `self-hosted`…), so `npm search` finds it.
- The README, also shown on npm, opens with a short introduction and the Quickstart: install with Homebrew or npm, then `openfabriq init` and `openfabriq start`.

## [0.1.5] - 2026-11-17

### Changed

- The studio opens in the light theme by default, even when the system is in dark mode. The theme button goes light, dark, then system, and "system" is now remembered by name: if you had picked it, pick it again once.
- During an internal review, a run's page now says who works: "change-reviewer is reviewing, round 1 of 2", or "implementer is fixing the findings of round 1", and its timer counts from when that began. A run without a reviewer still shows "Working…" with the run's elapsed time.

## [0.1.4] - 2026-11-16

### Changed

- `openfabriq init` now asks whether an agent should review each change before the pull request opens, whichever example the factory starts from, and adds or removes the reviewer accordingly.
- The studio's **Generate the wiki** starts the run at once, instead of at the engine's next reading of GitHub, up to a minute later.
- The studio's overview shows four figures per tab. **Productivity**: autonomy, merge rate, issues resolved by a merged pull request, and human interventions, with the runs per day, autonomy and success as a 7-day average, and the pull requests opened and merged since the start of the period. **Cost and return**: spent, cost per run, per merged pull request and per agent hour, the cost per day and per agent, and where the money went. A note explains each figure that needs it. "Merged as written" and "Issue to merge" are gone, and the studio no longer reads the repository's merged pull requests with GraphQL.

## [0.1.3] - 2026-11-16

### Added

- `openfabriq deploy coolify` runs the engine on your Coolify through its API, with no variables to export: it asks for Coolify's address and token and a Claude credential, masked, uses the GitHub App of `connect github`, gives the studio a domain if you want, with sign-in with GitHub, a password, or both, deploys, and reports the engine's checks. `openfabriq connect github --url` now also saves the app's client for sign-in with GitHub.

### Changed

- `openfabriq connect github` no longer shows the app's key and client secret once it has saved them, and gives the terminal back as soon as it is done. `openfabriq connect github env >> .env` writes a server's variables.
- The documentation's Coolify page sets the engine up with `openfabriq deploy coolify`; the Claude Code prompt for Coolify is gone.

## [0.1.2] - 2026-11-16

### Added

- `openfabriq --version` (or `-v`) prints the installed version.

### Changed

- Releases are staged on npm by the release workflow, with provenance, and published once a maintainer approves them; the Homebrew formula follows npm by itself.

## [0.1.1] - 2026-11-16

### Changed

- **The documentation site is online** at [openfabriq.dev](https://openfabriq.dev), and the npm package's homepage points to it.
- **The README** opens with "Your AI software factory, as code.", and its video plays again.

## [0.1.0] - 2026-11-16

The first public release, 0.1.0, built from November 1 to 7, 2026: a factory described in a few files that runs on a developer's machine or a team's server, easy to set up and pleasant to follow.

### Added

- **The `openfabriq/` format**: agents, automations (`when`, `agent`, `can`), limits and the factory's settings in readable Markdown and YAML files, validated with clear messages.
- **The CLI**: `init`, `validate`, `doctor`, `plan`, `apply`, `start`, `status`, `run`, `mcp`, `connect`, `secret` and `update`. `plan` shows what will change, `apply` applies it, and `start` shows the plan and applies it once you type yes.
- **AI onboarding**: `openfabriq init` opens a Claude Code session that reads the repository, asks a few questions and writes the factory; `init --example <name>` copies one of the templates in [`examples/`](https://github.com/openfabriq/openfabriq/tree/main/examples).
- **The local engine**: watches GitHub through `gh`, runs agents with the user's Claude Code in a worktree, and applies only the outputs `can` allows (pull requests, comments, labels, issues, closing an issue or a pull request, merging a pull request under the factory's conditions). Pull requests that fall into conflict can be resolved by an agent. A persistent queue, `setup` commands, ignored paths, and reliable schedules with a time zone and catch-up after sleep.
- **The harness**: named `commands` for agents, `checks` run by the engine before it applies code, the factory's own `scripts/`, environment variables and secrets kept on the engine's machine.
- **The internal review**: `reviewed_by` on an automation names an agent that reviews the change before the pull request exists. Its verdict (`approved`, `needs_changes`, `needs_human`) goes back to the implementer at most `review_rounds` times; the pull request reaches people with one line on the review and the labels `ready-to-merge` and `risk:low`, `risk:medium` or `risk:high`, or with `needs-human` and only the findings still open. The rounds are on the run's page in the studio, and the `02-sdlc` template reviews this way instead of on GitHub.
- **Safety**: no GitHub credentials for agents, a sandbox for the agents' shell and the engine's commands, network rules (`network`: the sites agents and commands reach, the package registries and GitHub by default), commits that change CI workflows refused, secrets masked in command output, and what a run started by untrusted text writes does not start the automations kept for maintainers.
- **Integrations through a relay** the user deploys, on Cloudflare or self-hosted with Docker: Slack mentions and thread replies, Linear labels and delegation, new Sentry issues, and signed webhooks from any service. MCP servers for agents, chosen tool by tool.
- **The studio**: a local app with the projects, agents, runs, the readable detail of a run, a board, a graph of the workflow, metrics, and a read-only chat with the factory. It opens with a token, or with a password on a server.
- **openfabriq as a connector of Claude**: with the studio's password and domain, the engine serves its read-only MCP server at `https://<domain>/mcp`, for Claude Desktop, claude.ai and Claude Code, behind OAuth whose key is the studio's password.
- **Running for a team**: the engine on a server with an Anthropic API key, in Docker with `docker-compose.yml`.
- **A GitHub App of your team** instead of a token (trial): `openfabriq connect github` creates it from a manifest, and the engine works as it with a token per repository, renewed by itself, that reads the CI's checks; no bot account to create.
- **Sign-in with GitHub** to the studio and to the connector on a server: whoever can write to a repository of the factory enters with their own GitHub account, through the team's GitHub App, and is out within the hour once removed. Failed sign-ins count per address, so a stranger on the public domain can no longer lock the team out.
- **Distribution**: an npm package and a Homebrew formula.
- **Documentation**: a static site in [`packages/docs`](https://github.com/openfabriq/openfabriq/tree/main/packages/docs).
