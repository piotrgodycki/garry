---
name: straitjacket
description: Before running any tool or starting a code review, classify the change by technical area (devops, android, ios, native, python, typescript, javascript, docs) and keep the review within that area. Flag risky changes for the sandbox. Use at the start of every review, the pre-push gate and the full quality review. Only in repositories owned by piotrgodycki.
---

# Straitjacket

Every review starts in a straitjacket. Before anything runs, you classify the change by technical area and then stay within it: only fitting tools run, every reviewer (you, a subagent, a second model) gets the same area checklist, and anything no tool understands is named instead of passing silently. A PR that changes a GitHub workflow is reviewed as DevOps, not linted as TypeScript.

Source: `src/straitjacket.ts` and QIP 006 in `piotrgodycki/qvac-code-review`.

## Scope

This skill applies only to my private projects, that is repositories owned by the user `piotrgodycki` (not an organisation). Check it first:

```bash
gh repo view --json owner -q .owner.login 2>/dev/null || git remote get-url origin
```

If someone else owns the repository (e.g. an organisation), do not use this skill; follow that repository's conventions. If it cannot be determined (no remote), ask the user whether this is a private or a client project, and after the answer set `git config --local skills.scope personal` (or `client`).

## Steps

1. **File list.** For a change: `git diff --name-only <base>...HEAD`. For a full review: the files in scope.
2. **Classify.** Each file goes to the first matching area in the table (ordered from most to least specific). A file with no area is `other`.
3. **Summary** at the top of the result, e.g. `typescript 7 · devops 1 (review by hand) · docs 2`.
4. **Tools.** Run only the tools of areas present in the change. A workflow-only change does not run TypeScript lint.
5. **Checklist.** For every area with no tool, write `review by hand` and go through its checklist by hand. A subagent or second model gets the same checklist, with: *Judge each finding only within these areas.*
6. **Risk.** Check the risk rules. A risky change goes to the sandbox (below) before its tests or scripts run.

## Areas

| Area | Recognised by | Tools today | Reviewer checklist | Proposed tools |
| --- | --- | --- | --- | --- |
| 🛠️ devops | `.github/`, `Dockerfile`, `scripts/ci/`, `*.sh` | by hand | triggers (`pull_request_target` runs with secrets), job permissions and secret scope, actions pinned to a commit SHA, cache keys a PR can poison, time budget and `timeout-minutes` | actionlint, zizmor, shellcheck |
| 🤖 android | `android/`, `*.kt`, `*.kts`, `*.gradle` | by hand | work on the main thread, activity and service lifecycle, runtime permissions, JNI boundary and native memory, ProGuard/R8 keep rules | Android Lint, detekt |
| 🍎 ios | `ios/`, `*.swift`, `*.pbxproj`, `Podfile`, `*.m`, `*.mm` | by hand | UI work off the main thread, retain cycles in closures, entitlements and `Info.plist` keys, Objective-C/C++ bridging | SwiftLint |
| ⚙️ native | `*.c`, `*.cc`, `*.cpp`, `*.h`, `*.hpp`, `CMakeLists.txt`, `*.cmake` | by hand | buffer bounds and lifetime, memory ownership across the JS/native boundary, threads, ABI and prebuild compatibility | clang-tidy, cppcheck |
| 🐍 python | `*.py` | by hand | swallowed exceptions, shell and subprocess input, unpinned dependencies | ruff, bandit |
| 🟦 typescript | `*.ts`, `*.tsx`, `*.mts`, `*.cts` | oxlint, type-aware ESLint, AST detectors, jscpd, knip | unawaited promises and swallowed errors, type escapes (`any`, `as`, `!`), listeners, timers and workers released, public API and config contract changes | in use |
| 🟨 javascript | `*.js`, `*.jsx`, `*.mjs`, `*.cjs` | as typescript | unawaited promises and swallowed errors, ESM/CJS mismatch, listeners, timers and workers released | in use |
| 📄 docs | `*.md`, `*.mdx` | by hand | statements that contradict the code, commands that no longer run | markdownlint, lychee |

If the repository already has a tool for an area (e.g. `ruff` in `pyproject.toml`, `detekt` in Gradle), use it: the area is no longer "by hand".

## Risky changes

A change is risky when it can run code at install, build or CI time, or reach secrets. Each matching rule is one reason:

| Rule | Files |
| --- | --- |
| CI workflow or action (secrets, permissions) | `.github/workflows/`, `.github/actions/` |
| dependencies (new code, install scripts) | `package.json`, lockfile, `pnpm-workspace.yaml`, `.npmrc` |
| shell or container script | `*.sh`, `Dockerfile` |
| native build (compiled code) | `CMakeLists.txt`, `binding.gyp`, `*.cmake` |
| agent and hook configuration | `.agents/`, `.claude/`, `.githooks/`, `.husky/`, `AGENTS.md` |

For a risky change:

- In the result: `⚠ risky change` and the reasons.
- Its tests, reproductions and scripts run in the sandbox first, not on the host. Ask the user (default yes). If they decline or Docker is missing, do not block the work, but say plainly that the change was not sandboxed.
- In CI such a change runs on `pull_request` (no secrets), never on `pull_request_target`.

## Sandbox

A container with no network, no secrets, no capabilities and the code read-only:

```bash
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges \
  --read-only --tmpfs /tmp --tmpfs /work:exec \
  -v "$PWD":/src:ro -w /work node:22-slim \
  sh -c 'cp -r /src/. /work && <test command>'
```

Install dependencies before entering the sandbox, from the lockfile and without scripts (`pnpm install --frozen-lockfile --ignore-scripts`), because the sandbox has no network. A reproduction that needs host tooling is skipped in the sandbox with a note, not silently.
