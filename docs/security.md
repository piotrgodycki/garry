# Security

- Security review runs in CI: `pnpm audit` plus a Semgrep SAST scan.
- Dependabot version updates are off for now (removed to keep the single branch quiet
  before the MVP). `pnpm audit` still guards dependency vulnerabilities.
- Secrets are never committed. Tokens live in `.env.local` only (see `.env.example`).
- `pnpm audit` ignores exactly two advisories, both in Expo's development CLI
  (`@expo/cli`), which runs on a developer's machine and is never part of the app,
  the server or the npm package: GHSA-86w9-cpqp-85rv (node-forge, no fixed version,
  used only to read iOS signing certificates for `expo run:ios`) and
  GHSA-mrhx-c7xc-m3w5 (zod 3, used to validate Expo dev tools plugins; Garry's own
  packages use the fixed zod 4). The list is `pnpm.auditConfig` in `package.json`;
  drop an entry as soon as Expo ships a fixed version.
- The terminal in Files is a shell on the computer running Garry, so only that
  computer may open one: paired devices get 403, writes from another site are
  refused, at most 8 run at once, and they end when Garry stops.
  `GARRY_TERMINAL=off` turns it off for everyone.
- Any site open in the browser can call `localhost`, so on this computer the server
  answers only Garry's own pages: a request with another site's `Origin` is refused,
  reads included (`GARRY_UI_ORIGINS` adds origins). The apps send their device token
  and are not origin checked. A paired device installs or proposes a skill from its
  SKILL.md text only, never from a folder on the computer running Garry.
- A project's checks are a command run on the computer running Garry, in the
  work's folder, after an agent's turn. Only that computer can set the command
  (paired devices get 403). It runs the project's own code, including what the
  agent just wrote, with your user's rights and without a sandbox, so it gets
  no GitHub token of Garry's in its environment. A repository with test keys
  (`.env.agents`) gives its checks those and no other secret, and its other `.env`
  files are hidden from them where the system allows it; see
  [Test keys for agents](./project-settings.md#test-keys-for-agents).
- An agent is Claude Code run in the work's own copy of the repository. It accepts
  edits only there; the skills it was given are read-only, a reviewer cannot edit
  at all, and no agent can push. Its environment carries no tokens, keys or
  passwords except what Claude Code signs in with and the repository's test keys, and
  it is refused reading `.env` files. This is Claude Code's own
  permission check, not a sandbox: `pnpm -C garry-tool real-agent` checks it
  against the real Claude Code. See [How agents work](./agents.md).
- `garry serve` listens on `127.0.0.1` only. Phones and other computers connect after
  pairing with a one-time QR code and send a per-device token; see
  [Phones and other computers](./cli-more.md#phones-and-other-computers).
- Before the MVP the project uses a single branch (`main`) with direct commits. Branch
  protection and a pull request only flow come later, when `main` and `develop` are
  split. CI still runs the security review on every push.
- Copilot reviews pull requests following [`.github/copilot-instructions.md`](../.github/copilot-instructions.md).
