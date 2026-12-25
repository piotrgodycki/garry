<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/garry-logo-dark.svg" />
    <img src="assets/garry-logo.svg" alt="Garry" width="300" height="88" />
  </picture>
</p>

<p align="center">
  <b>One supervisor agent you talk to. A crew of agents that builds, reviews and tests.</b><br />
  Garry takes a feature from an idea to draft pull requests across your repositories, contract first, and never merges.
</p>

<p align="center">
  <a href="https://github.com/piotrgodycki/garry/actions/workflows/ci.yml"><img src="https://github.com/piotrgodycki/garry/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/piotrgodycki/garry?color=d9573a" alt="License: MIT" /></a>
  <img src="https://img.shields.io/github/last-commit/piotrgodycki/garry?color=17181b" alt="Last commit" />
  <img src="https://img.shields.io/badge/status-early%20development-a16207" alt="Status: early development" />
  <a href="https://github.com/piotrgodycki/garry/pulls"><img src="https://img.shields.io/badge/PRs-welcome-15803d" alt="Pull requests welcome" /></a>
</p>
<p align="center">
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22-5fa04e?logo=nodedotjs&logoColor=white" alt="Node.js 22 or newer" />
  <img src="https://img.shields.io/badge/pnpm-10-f69220?logo=pnpm&logoColor=white" alt="pnpm 10" />
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white" alt="TypeScript, strict" />
  <img src="https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white" alt="Vite 8" />
  <img src="https://img.shields.io/badge/Electron-macOS-2b2e3a?logo=electron&logoColor=white" alt="Electron on macOS" />
  <img src="https://img.shields.io/badge/Expo-iOS-000020?logo=expo&logoColor=white" alt="Expo on iOS" />
  <img src="https://img.shields.io/badge/agents-Claude%20Code-d97757?logo=claude&logoColor=white" alt="Agents: Claude Code" />
  <img src="https://img.shields.io/badge/security-pnpm%20audit%20%2B%20Semgrep-17181b" alt="Security: pnpm audit and Semgrep" />
</p>

<p align="center">
  <a href="#how-it-works">How it works</a> |
  <a href="#quick-start">Quick start</a> |
  <a href="#a-tour">A tour</a> |
  <a href="#build-with-agents">Build with agents</a> |
  <a href="#apps">Apps</a> |
  <a href="#guides">Guides</a> |
  <a href="./ARCHITECTURE.md">Architecture</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.png" />
    <img src="docs/screenshots/hero-light.png" alt="Garry's Live page on the desktop, and the iPhone app beside it" width="100%" />
  </picture>
</p>

## Why Garry

- **One conversation.** You talk to Garry; it delegates every stage of the software development lifecycle to specialized agents, one per repository.
- **Contract first.** A Contract Registry keeps services aware of each other: the contract is updated and validated before any code is touched.
- **You stay in charge.** Agents never push, Garry never merges, and a step that cannot be undone waits for your yes.
- **Work you can trust.** The project's checks run after every turn of an agent, kept away from your secrets (and, if you choose, the network); red goes back to the agent, green is ready for review.
- **Costs under control.** Agents use your Claude plan by default, with limits on a turn's length and cost, a budget for the day, and **Stop all**.
- **Everywhere you are.** A dashboard in the browser, a desktop app for macOS, an iPhone app and a CLI, all on one local server.

It starts with microfrontends (React 19, Vite and Module Federation) and also handles backend services, each with its own repository, database and stack.

> [!NOTE]
> Garry is in early development. CI runs every agent flow against a stand-in for Claude Code; `pnpm -C garry-tool real-agent` checks the same limits against the real one and is not part of CI. The CLI is not on npm yet: run it from source.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/how-it-works-dark.svg" />
  <img src="assets/how-it-works-light.svg" alt="You describe a feature; Garry takes it through spec, plan, design, implement, review, test and integrate with an agent per repository; you review and merge the draft pull requests" width="100%" />
</picture>

A feature's pipeline is composed from the skills manifest, ordered by the service dependency graph, and routed stage by stage to an agent and a model (**Model routing**; by default Opus thinks, Sonnet writes and reviews, Haiku tests). The run stops at its gates and waits for a person. The full design is in [ARCHITECTURE.md](./ARCHITECTURE.md), the stages in [The Garry SDLC](./docs/sdlc.md), and how agents work together in [docs/agents.md](./docs/agents.md).

## Quick start

```bash
pnpm install
pnpm dev
```

`pnpm dev` starts the server on http://localhost:8123 and the dashboard with hot reload on http://localhost:3000. This repository uses **pnpm only** and needs Node.js 22 or newer.

Garry starts empty: there is no sample data. Add your services in the dashboard (Services, Add service) or with `garry service add`, optionally on a tech stack you compose first (Stacks, or `garry stack add`), and lay out how they fit together (Architecture). They go to `./registry` when it has a `catalog/`, else to `~/.garry/registry`. Then create a feature (New feature, or `garry feature new`) and watch its pipeline.

Without development tools, `pnpm -C garry-ui build` once and `pnpm serve`: the server hosts the dashboard and the API together on http://localhost:8123.

Configuration is optional: copy [`.env.example`](./.env.example) to `.env.local` and fill in what you need. GitHub needs no file at all: paste a token in Settings (GitHub) or with `garry github login`, or sign in with the GitHub CLI.

## A tour

**Live** is mission control: every agent of the project as a lane on a timeline, built from what the agents actually did (working, waiting on you, ready, failed). What needs you sits beside it in the agent's own words, and you answer right there.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/live-dark.png" />
  <img src="docs/screenshots/live-light.png" alt="Live: what needs you, and every agent as a lane on a timeline" />
</picture>

Every page sits in the same frame: a rail with every page, a top bar with the project and Garry at a glance (need you, working, ready, **Stop all**), and **Garry's field** at the foot of every page. Type or dictate (**Cmd/Ctrl+J**), and Enter puts the message in line; Garry works on one message at a time, in one conversation per repository. **Cmd/Ctrl+K** focuses the field, a page's name goes to that page, and a slash starts a command (`/remember`, `/forget`, `/memory`, `/new`, `/pair`, `/stop`, `/stopall`, `/resume`, `/help`). Paper by day, graphite by night; colour only ever means a state.

**The feature pipeline** shows a feature's orchestration from left to right, each stage with the agent and model doing it for Garry and for every service.

![The feature pipeline](docs/screenshots/pipeline.png)

**Architecture** is a board of services and the platforms they run on, joined like puzzle pieces, for the whole project and for each repository. A wizard builds a board from a few plain questions, ready-made architectures give a start, and the board stays editable by hand. Platforms include AWS, Cloudflare, Vercel, Supabase, Kubernetes, your own servers, Akamai, Fastly and Adobe Experience Manager.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/architecture-board-dark.png" />
  <img src="docs/screenshots/architecture-board-light.png" alt="The architecture board" />
</picture>

<table>
  <tr>
    <td width="50%"><b>Build</b>: describe a change, an agent works on it in its own branch.<br /><img src="docs/screenshots/build.png" alt="Build" /></td>
    <td width="50%"><b>A piece of work</b>: the conversation, the diff, commit and pull request.<br /><img src="docs/screenshots/thread.png" alt="A piece of work" /></td>
  </tr>
  <tr>
    <td><b>Dashboard</b>: ideas, agents at work, shipped.<br /><img src="docs/screenshots/dashboard.png" alt="Dashboard" /></td>
    <td><b>Architecture</b>: the whole page, with the blocks to add.<br /><img src="docs/screenshots/architecture.png" alt="Architecture" /></td>
  </tr>
  <tr>
    <td><b>Stacks</b>: the technologies each service is built with.<br /><img src="docs/screenshots/stacks.png" alt="Stacks" /></td>
    <td><b>Model routing</b>: which agent and model handle each stage.<br /><img src="docs/screenshots/routing.png" alt="Model routing" /></td>
  </tr>
  <tr>
    <td><b>Settings</b>: projects (export and import) and the GitHub connection.<br /><img src="docs/screenshots/settings.png" alt="Settings" /></td>
    <td><b>Layers</b>: what an agent is given, per project, repository and service.<br /><img src="docs/screenshots/layers.png" alt="Layers" /></td>
  </tr>
</table>

The pictures come from the real dashboard and phone app, run against a demo project with a stand-in for the agents (`pnpm -C garry-tool readme-shots`).

## Build with agents

In **Build** you give work to agents (Claude Code) and watch it happen. Add a repository from GitHub or a folder on this computer, say what should change, and choose who works on it: one agent, an agent and a reviewer, or several steps in a row.

- **Isolated.** Every piece of work gets its own branch and git worktree, so your checkout is never touched.
- **Checked.** One command of yours (types, lint, tests) runs after every turn, with no secrets and, if you choose, no network. A red result goes back to the agent a few times before the work waits for you.
- **Honest about how a turn ended.** Done, a question for you, or a request for your yes before deleting data, adding a dependency or changing a contract.
- **Guarded.** A reviewer cannot edit, skills are read-only, no agent can skip or switch off a hook (`--no-verify` is refused), and agents have no push tool.
- **As autonomous as you allow.** By default you commit and open pull requests. Raise the level per repository and Garry commits work that passed the checks and a review, or opens a draft pull request as well. It never merges.
- **Reviewed regularly.** Build reminds you when a repository's full quality review is due (every 7 days by default) and starts it with one press; Garry never starts it by itself.

### Limits and cost

Agents use only the Claude plan Claude Code is signed in with: no API key reaches them unless you opt in, per repository or with `GARRY_BILLING=any`. Everything is set in the interface, per repository:

| Limit | Default |
|---|---|
| Who pays | the Claude plan only |
| Most a turn may cost | 2 dollars |
| Budget for a day | 15 dollars |
| Longest turn | 20 minutes |
| Agents at once | 2 |
| Times red checks go back to the agent | 2 |

`garry usage` and a repository's settings show what was used, by day, model, role and who paid. Details: [Build with agents](./docs/build.md), [Project settings](./docs/project-settings.md) and [Quality](./docs/quality.md).

## Projects and layers

Everything one product is made of (services, contracts, features, stacks, routing, the architecture board and the repositories agents work on) lives in a Garry project. Switch projects in the rail; export one to a single `.garry.json` file and import it on another computer (Settings, or `garry project export` / `import`). See [docs/cli-more.md](./docs/cli-more.md#garry-project).

What an agent knows about your project comes in layers: **project > repository > service**. Skills, stacks and the team's notes are set once for the project, changed per repository and added to per service, and an agent gets the sum. See [docs/layers.md](./docs/layers.md).

## Apps

| Where | What |
|---|---|
| Browser | the dashboard, on macOS, Windows and Linux |
| CLI | `garry`, on macOS, Windows and Linux |
| macOS | the desktop app, with the server built in and Touch ID |
| iOS | the iPhone app, paired with a Garry server on any computer, with Face ID |

Windows, Linux and Android apps: [#19](https://github.com/piotrgodycki/garry/issues/19).

### Desktop

`garry-desktop` is Garry as an app for macOS: the dashboard in its own window with the server built in. File, Open Project picks the folder with your registry; Devices, Allow Phones and Other Computers, then Pair a Device, shows the pairing QR code.

- **Run it**: `pnpm desktop` builds the app from source and starts it. Actions, Desktop, Run workflow builds a `.dmg` (Apple silicon and Intel) for any commit; releases attach the same installers.
- **Touch ID**: the app opens locked, locks again when the screen locks, the Mac sleeps or after ten idle minutes, and asks for Touch ID before it starts new work, commits or opens a pull request.
- **In the menu bar**: Garry's G shows whether an agent is working, needs you or has work ready for review; notifications say when that changes. The same status is `GET /api/status`.
- The installers are not code signed yet: right click the app, Open, or run `xattr -cr /Applications/Garry.app`. Signing starts once the `CSC_LINK` and `CSC_KEY_PASSWORD` secrets (and Apple's notarization secrets) are set.

### Mobile

<table>
  <tr>
    <td width="26%"><img src="docs/screenshots/iphone-light.png" alt="The iPhone app by day" /></td>
    <td width="26%"><img src="docs/screenshots/iphone-dark.png" alt="The iPhone app at night" /></td>
    <td>
      <code>garry-mobile</code> is Garry on your phone, in the same look as the dashboard: what needs you first, answered right there, then the agents at work and the features with the stage each is at. It talks to the server on your computer over your Wi-Fi (or Tailscale), after pairing once with a QR code.
      <ol>
        <li>On the computer: <code>pnpm serve --host 0.0.0.0</code>, or in the desktop app Devices, Allow Phones and Other Computers. A pairing QR code is shown; <code>garry pair</code> shows a new one.</li>
        <li>Install <b>Expo Go</b> on the phone, run <code>pnpm mobile</code> on the computer and scan the QR code it prints.</li>
        <li>In the app, scan Garry's pairing QR code. The phone gets its own key, kept in the iOS keychain; <code>garry devices revoke &lt;id&gt;</code> cuts it off.</li>
      </ol>
      Face ID, notifications and App Store builds: <a href="./docs/mobile.md">docs/mobile.md</a>.
    </td>
  </tr>
</table>

## Packages

| Package | Role |
|---|---|
| `garry-tool` | the `garry` CLI and the HTTP server (REST and SSE), with the registry schemas, the pre-installed skills and the test registries; the one package built for npm, as `garry` |
| `garry-ui` | the dashboard (Vite and React), served by `garry serve` |
| `garry-desktop` | the desktop app for macOS (Electron, with `garry serve` built in) |
| `garry-mobile` | the app for iOS (Expo, React Native) |
| `garry-client` | typed client for the server (REST, live stream, pairing), used by the mobile app |

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | start the server and the UI together |
| `pnpm serve` | server only, on :8123 |
| `pnpm ui` | UI only with hot reload, on :3000 (needs the server) |
| `pnpm desktop` | build and start the desktop app |
| `pnpm mobile` | start the mobile app for Expo Go |
| `pnpm garry <command>` | the CLI from source, for example `pnpm garry repos` or `pnpm garry usage` |
| `pnpm scaffold` | the interactive scaffolding wizard |
| `pnpm -r typecheck` | type check every package |
| `pnpm lint` and `pnpm format:check` | lint and formatting, as CI runs them |
| `pnpm -C garry-tool check:registry <dir>` | validate a registry (for example `testdata/registry/frontend`) |
| `pnpm -C garry-tool check:skills` | validate the skills manifest |
| `pnpm -C garry-tool readme-shots` | retake this README's pictures (after `pnpm -C garry-ui build` and `pnpm -C garry-mobile export:web`) |

## Guides

- [The Garry SDLC](./docs/sdlc.md): how a feature goes from an idea to production, stage by stage.
- [The garry CLI](./docs/cli.md) and [more commands](./docs/cli-more.md): every command with its options.
- [Build with agents](./docs/build.md) and [Project settings](./docs/project-settings.md): giving work to agents, and what Garry may do in a repository.
- [How Garry's agents work together](./docs/agents.md) and [Quality](./docs/quality.md): who starts whom, and what keeps the work honest.
- [Security](./docs/security.md) and [CI](./docs/ci.md): how your code, tokens and devices are kept safe, and what every push runs.
- [Roadmap](./docs/roadmap.md) and [Architecture](./ARCHITECTURE.md).

## Continuous integration and security

Every push and pull request runs [`ci.yml`](./.github/workflows/ci.yml): lint and format, typecheck, the registry and skills, the browser tests of the dashboard and the iPhone app, the agent flows, the package, the dash guard and a security review (`pnpm audit` and Semgrep). Pull requests also get an AI review and screenshots.

## Conventions

- English only, with plain ASCII punctuation. No em dashes. The dash guard enforces this in CI.
- Contract first: nothing touches code until the contract in the registry is updated and validated.
- Small files for agents: a pre-commit hook refuses a staged file over 5,000 tokens and says how to split it. Garry runs the same check on agents' work, and `garry hooks install` adds it to any repository ([details](./docs/cli-more.md#garry-hooks)).
- One Garry: the worm's shape lives in `garry-ui/app/GarryMark.tsx`; the logo, the favicon and the app icons are drawn from it by `pnpm -C garry-tool brand`, and CI fails if a committed one differs.

## License

[MIT](./LICENSE). Contributions are accepted under the same license.
