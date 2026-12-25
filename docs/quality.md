# Quality: what keeps agents' work honest

Garry does not take an agent's word for it. Four things stand between an agent's
change and your repository.

1. **The project's checks.** One command per repository (types, lint, tests) that
   Garry runs after every turn that changed something. Red goes back to the agent
   with the output; still red after the retries, the work waits for you. See
   [Project settings](./project-settings.md). A repository can keep every
   secret, and the network, away from them.
2. **A reviewer that cannot edit.** In a pair the reviewer reads the diff and
   answers APPROVED or CHANGES. It has no editing tools, runs on the model the
   routing profile gives the review stage, and follows the review skills below.
3. **A person at the gates.** An agent asks before a step that cannot be undone,
   a feature's run stops for your yes after the spec, before a contract change is
   built on and before integration, and nothing is ever merged for you.
4. **Limits.** Time for a turn, agents at once, a budget for the day, and
   **Stop all**.

## No way around a hook

`--no-verify` is forbidden. An agent does not commit at all: Garry refuses it
`git commit`, `git config` and `git -c` by name, on top of not allowing them, so
there is no commit to skip a hook on and no way to point git at other hooks,
and its standing rules say so in words. Garry makes the commit itself, with a
plain `git commit`, so the repository's own hooks run and a hook that refuses
stops it. A skill that asks for `--no-verify` fails Garry's audit and is not
installed. `test:isolation` checks all of this.

## The review skills

Two skills from [`piotrgodycki/skills`](https://github.com/piotrgodycki/skills)
ship with Garry for the review stage:

| skill | what it adds to a review |
| --- | --- |
| `straitjacket` | classify the change by technical area first, and keep the review and its tools within that area |
| `review-evidence` | what counts as a finding: no reproduction means no bug, the author does not approve their own finding, and how a finding is written up |

The reviewer of a pair in Build is given both, and so is the review stage of a
feature's run. A writer is not.

## Pinned copies

The two skills are copies, kept byte for byte in
`garry-tool/skills/skills/pinned/`. For each one `manifest.json` records a
`pin`: the repository, the full commit it was taken at, its path there, and the
sha256 of the copy. `pnpm -C garry-tool check:skills` and `test:pins` in CI fail when a copy
no longer matches its pin, so a skill cannot change under an agent without a
commit here that says so.

To move to a newer version of a skill:

```bash
# in a clone of piotrgodycki/skills, at the commit you reviewed
git show <commit>:skills/quality/straitjacket/SKILL.md > garry-tool/skills/skills/pinned/straitjacket/SKILL.md
sha256sum garry-tool/skills/skills/pinned/straitjacket/SKILL.md
# put the commit and the hash into the skill's pin in garry-tool/skills/manifest.json
pnpm garry skills audit    # the security audit of every skill
pnpm -C garry-tool test:pins
```

Read the diff of the skill before you move the pin: its text becomes
instructions for an agent.

## The full quality review

A diff gate cannot find what is already wrong. Every week (a repository's
setting) Build says that the full quality review is due, with a button. The
button starts an agent that reviews the whole repository at one commit, is given
the two review skills above, changes no code, proves each finding with a
reproduction, writes a report under `quality/runs/`, and ends by asking you
which findings to act on. Garry never starts it by itself: nothing of the
plan's limit is used until you press the button.

## Not built yet

- `quality-levels` when a repository is added. The skill does not pass Garry's
  security audit as written (it describes how to skip a hook), so it is not
  shipped. It needs rewording in `piotrgodycki/skills` first.
- A full sandbox for files. The checks can be kept from secrets, from the network and
  (with test keys) from the repository's other `.env` files, but they still run with your user's rights on the disk.
