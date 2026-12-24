---
name: review-evidence
description: Rules of evidence for code review findings. No reproduction means no bug, the author does not approve their own finding, a second model in a fresh context tries to refute it, doubt goes to a person, duplicates are searched before filing, priority is P1–P4 and the owner is a team. Use whenever you call something a bug in a review or file a finding. Only in repositories owned by piotrgodycki.
---

# Evidence for findings

A finding is a claim that code does something wrong. These rules make the claim checkable before anyone spends time on it. They keep reviews useful when both people and agents write and review code.

Source: `proposals/CONTRIBUTING-code-review.md`, `docs/details.md` and QIP 003 in `piotrgodycki/qvac-code-review`.

## Scope

This skill applies only to my private projects, that is repositories owned by the user `piotrgodycki` (not an organisation). Check it first:

```bash
gh repo view --json owner -q .owner.login 2>/dev/null || git remote get-url origin
```

If someone else owns the repository (e.g. an organisation), do not use this skill; follow that repository's conventions. If it cannot be determined (no remote), ask the user whether this is a private or a client project, and after the answer set `git config --local skills.scope personal` (or `client`).

## Seven rules

1. **Prove it.** A bug comes with a script or test that fails on the current code by running the real source file, not a copy. Stub only where a platform is missing (e.g. an Expo module in Node). When a script is impossible (an advisory, configuration), tool output is the evidence. A finding without evidence is a question (`Question`), not a bug.
2. **Find boundaries with a tool.** When you suspect an edge case (numbers, lengths, time), use a property test (fast-check, Hypothesis) instead of a hand-picked input.
3. **The author does not approve it.** Whoever wrote the finding, person or model, does not confirm it. In private repos: a subagent in a fresh context (another model, if available) gets the finding, the cited code, the evidence and the area checklist from `straitjacket`. Its job is to refute it. Verdict: `holds`, `refuted` or `unsure`, with one sentence of reason.
4. **Send doubt to a person.** The `needs-qa` label (see `human-qa`) when any rule applies:
   1. the proof used a stub instead of the real environment,
   2. the impact depends on judgment,
   3. the fix reverses a deliberate maintainer decision,
   4. the second model returned `refuted` or `unsure`.
5. **Search before filing.** Issues and PRs, open and closed, several phrasings (symptom, function name, path). Write down the queries and the date.
   ```bash
   gh search issues "<words> repo:<owner>/<repo>" --include-prs --state all --limit 20
   ```
6. **Name an owner** as a team or area, in plain text. No @mentions in the body, so nobody is notified before approval.
7. **Record rejections too.** A rejected candidate (intended code, handled elsewhere, unreachable) gets a decision with a reason and a pointer to the code or document that settles it. Later reviews skip it.

## Priority

Priority comes from impact and reach, never from the number of tool hits.

| Priority | When |
| :---: | --- |
| ![P1](https://img.shields.io/badge/-P1-b60205?style=flat-square) | data loss or silent corruption, security, a core flow is broken, no workaround |
| ![P2](https://img.shields.io/badge/-P2-d93f0b?style=flat-square) | reproduced and reachable by a user or app, a workaround exists |
| ![P3](https://img.shields.io/badge/-P3-fbca04?style=flat-square) | limited reach, dependency hygiene with no known exploit, developer tooling |
| ![P4](https://img.shields.io/badge/-P4-0e8a16?style=flat-square) | rare case, cosmetic, minor inconsistency |

If the repository has its own priority bands, use them instead.

## Filing

Issue text in English, in the repository's bug template, or if it has none, following `quality-review/references/finding-template.md`. Open the issue only after the user approves (`bug-to-issue`). Labels: `bug`, `P1`–`P4`, `needs-qa` when a rule from point 4 applies. Say honestly how the finding was found (tool, audit, code reading).
