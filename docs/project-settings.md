# Project settings

What Garry may do in one repository. Change them in Build, under the repository's settings, on the computer running Garry.

## Pushing, checks, limits and autonomy

Agents never push: they have no push tool, and `git push`, `gh pr` and
`git remote` are blocked for them. A push happens only when you open a pull
request from Garry, and each project decides how:

| Setting | Default | |
|---|---|---|
| push | `ask` | `ask`: Garry shows the branch, the remote, the base and the commits and waits for your yes (Touch ID or Face ID in the apps); `allow`: opening a PR pushes straight away; `never`: nothing leaves this computer |
| base branch | the repository's default | where pull requests go |
| branch prefix | `garry/` | new work: `garry/<what>-<id>` |
| protected branches | `main, master, develop, release/*` | never pushed to, even with a yes |
| draft PRs | off | open pull requests as drafts |
| checks | none | one command (for example `pnpm typecheck && pnpm lint && pnpm test`) that Garry runs in the work's folder after every turn of an agent |
| what the checks are kept from | Garry's and GitHub's tokens | the checks run code an agent has just changed. **Secrets**: no variable that looks like a password, key or token reaches them, Claude's included. **Network**: that, and no network at all (a new network namespace on Linux, `sandbox-exec` on macOS); where this computer cannot do that, the checks are red and say so, they never run open. The repository's own test keys (`.env.agents`, below) reach them in every mode |
| longest turn | 20 minutes | a turn that takes longer is stopped and the work waits for you; 0 is no limit |
| agents at once | 2 | how many agents work in this repository at the same time; more work waits for a free agent; 0 is no limit |
| budget for a day | 15 dollars | in dollars, counted from what Claude Code reports for each turn (an estimate on a Claude plan); once spent, no new turn starts that day |
| who pays | the Claude plan only | Claude Code uses an API key from the environment before the plan it is signed in with. "The Claude plan only" keeps `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and the Bedrock, Vertex and Foundry switches away from the agents, so a turn can only use the plan. "The API, when a key is set" lets the key through. Each turn's log says who paid |
| most a turn may cost | 2 dollars | in dollars; Claude Code stops a turn that goes over, by its own estimate (`--max-budget-usd`) |
| how hard the model thinks | left to the model | low, medium or high (`--effort`); less effort uses less of the plan's limit |
| quality review reminder | every 7 days | Build says when the repository's full quality review is due and offers a button that starts it; `GET /api/projects/<id>/review` asks, `POST` starts. Garry never starts it by itself, so it uses nothing of the plan's limit until you ask. 0 is no reminder |
| what Garry does by itself | nothing | 1: you commit and open pull requests. 2: Garry commits the work of a pair once the checks are green and the reviewer approved. 3: it also opens a draft pull request, which needs pushes set to allow. It never merges |
| what Garry does by itself, before a project is published | nothing | 2 and 3 accept the approved work into the local project instead ([Build](./build.md)); publishing always waits for your yes |
| times red checks go back | 2 | how often a red result is sent back to the agent to fix (0 to 5) before the work waits for you |

Agents cannot run tests or a linter themselves, so the checks are how their work
gets verified before you see it: when a turn ends with changes, Garry runs the
command and shows the result in the thread. Green work is ready for review. A
red result goes back to the agent with what the checks printed, and the thread
keeps counting as working, so a reviewer or the next step of a chain starts
only once the checks are green. Checks that stay red make the work need you,
and a commit is then refused unless you choose **Commit anyway**. A turn that
ends with a question is not checked (it waits for your answer), and neither is
a reviewer's. The command gets `GARRY_BASE` (the commit the work started from)
and `CI=1`, never Garry's GitHub token, and is stopped after 10 minutes.

An agent ends every turn by saying how it ended, on its last line: `GARRY: done`,
`GARRY: ask <question>` or `GARRY: approve <action>`. A question or a request
for your yes makes the work need you, wherever in the answer it came up, and a
pair or a chain waits on it; a turn marked done is ready even if it ends with a
question mark. Without the line Garry falls back to reading the last sentence.
Agents ask for your yes before deleting data or files they did not create,
adding or upgrading a dependency, changing a contract, a public API or a
database schema, or anything that cannot be undone. Live and the phone show
such a request with **Approve** and **Decline** (and an optional note); your
answer is recorded in the work's log and the agent goes on from there.

What Garry does by itself is off until you raise the level in a repository's
settings, on the computer running Garry. It applies to a pair (a writer and a
reviewer): the checks must be set and green, and the reviewer must answer
APPROVED. Without checks nothing is committed. Every step Garry takes or
declines to take is a line in the work's log with the reason, a pull request it
opens is always a draft, and merging is always yours. **Stop all** also stops
these steps.

**Stop all** in the top bar (or `/stopall`, or the phone's home screen) stops
every agent, its checks and what waits, in every repository, and keeps anything
from starting: messages, pairs, chains and Garry's own line all wait. Garry stays
stopped across a restart until someone presses **Resume** (or `/resume`). A pair
or chain that was under way when Garry was stopped or restarted waits for you.

Pushes are never forced and push only the thread's own branch. Change the
settings on the Build page (Push and branch settings, this computer only) or:

```bash
garry repos settings shop                          # show
garry repos settings shop --push never
garry repos settings shop --base develop --draft true --protect "main,prod/*"
```

## Test keys for agents

A repository can have a `.env.agents`: test keys for the agents and the checks
that work on it, and nothing else. Make it with **Make .env.agents** in the
repository's settings, or:

```bash
garry repos keys shop --init   # .env.agents, .env.agents.example, .gitignore
garry repos keys shop          # which keys they get (names only) and what looks wrong
```

Fill in `.env.agents` in the repository's folder, in the same form as a `.env`
file. It stays out of Git; `.env.agents.example` is committed and holds the names
only. Garry reads it from your checkout at every turn, so a change needs no restart.

- **Only these keys.** With the file there, agents and checks get its keys and no
  other secret from the environment. Without it the checks get what
  **what the checks are kept from** says, as before. What Garry read from its own
  `.env.local` and `.env` never reaches an agent, whatever its name.
- **Other `.env` files are closed.** Claude Code refuses an agent every `.env`,
  `.env.local` and the like, and every `.env.*` of the repository; the examples in
  the work's own copy stay readable. A search with `grep` inside that copy can still
  show a `.env` file that is committed to Git. For the checks, your other `.env` files
  look empty on Linux and are refused on macOS (`sandbox-exec`). A Linux that does
  not allow unprivileged user namespaces cannot do that: the checks run all the same,
  and Garry says so where it lists the keys. Only this repository's files are covered.
- **No Anthropic key.** `ANTHROPIC_*`, `CLAUDE_*` and any value that is an Anthropic
  key are refused, so the file cannot move an agent from your plan to the API. The API
  is still chosen under **who pays**, with the key set where Garry runs. Garry's and
  GitHub's tokens, and variables that change how programs run (`PATH`,
  `NODE_OPTIONS`), are refused too.
- **Warnings.** Build says when a key looks like a production one, is the same as in
  another `.env` file, or when the file is committed or not ignored. It is a guess
  from the name and the shape of the value; the key is still passed on.

Agents can see these keys, and so can the code they write. Use test accounts only,
with the fewest rights, a low spending limit and a separate test database.
Agents cannot run tests themselves: the checks are where the keys do their work.

## Keeping it cheap

Garry's agents are Claude Code. By default they use only the Claude plan Claude Code is signed in with: no API key reaches them, even when one is in the environment, so nothing is billed to an API account by accident.

A server someone deployed, with an API key of its own and no plan, asks for the API by name: start it with `GARRY_BILLING=any` and `ANTHROPIC_API_KEY` set, and every repository that has not chosen otherwise uses the key. One repository can be switched in its settings (**who pays**). With the API the limits are what you pay, and all of them are changed in the app: the day's budget, the most a turn may cost, the longest turn, agents at once and the effort in a repository's settings on Build, the review rounds of a pair when you start one, and which model does which stage in **Model routing**.

The default routing gives the thinking (spec, plan, design) to Opus, the code, its review and integration to Sonnet, and the tests to Haiku.

A turn that the plan's usage limit stops is not a failed turn: the work is kept as it is and waits for you, with Claude Code's own words on when the limit resets. Send the agent a message to go on.

`garry usage` (or `GET /api/usage?days=7`, and the settings of a repository in the app) shows what was used: turns and the cost Claude Code estimated, by day, repository, model, role and who paid, with how many turns went on fixing red checks. On a plan the dollars are an estimate of how much of the limit went, not a bill.

The agents of a pipeline (`garry feature <id> --live`, or Run with agents) work under the same settings when the service's worktree belongs to a repository Build knows: who pays, the most a turn may cost, the effort, the longest turn, the day's budget, and the checks. Red checks go back to the agent as often as the repository says, and then the run waits for you. A turn the plan's limit stops makes the run wait too; it does not fail it. Their turns are counted in the day's budget and in `garry usage`, as `pipeline: <stage>`. A repository Build does not know, and the registry, run under Garry's defaults for who pays, a turn's cost and its length; their turns are counted too.
