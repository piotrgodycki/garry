# How Garry's agents work together

This page explains who starts an agent, where it runs, what it is told, and who waits on whom. Every statement links to the code it comes from, under `garry-tool/src`. For the wider design (registry, skills, SDLC stages) see [ARCHITECTURE.md](../ARCHITECTURE.md).

## The parts

| Part | File | Role |
|---|---|---|
| Human | dashboard (`garry-ui`), phone (`garry-mobile`), `garry serve` API | Starts work, answers questions, reviews the diff, commits, opens the pull request. |
| `GarryQueue` | [`garry/queue.ts`](../garry-tool/src/garry/queue.ts) | "Talk to Garry": runs your messages one at a time, in one conversation per repository. |
| `Teams` | [`garry/teams.ts`](../garry-tool/src/garry/teams.ts) | Pairs (a writer plus a reviewer) and chains (steps in order) in one working copy. |
| Slash commands | [`garry/commands.ts`](../garry-tool/src/garry/commands.ts) | `/remember`, `/forget`, `/memory`, `/new`, `/pair`, `/stop`, `/help`. They run at once, without waiting in the queue. |
| `ThreadManager` | [`threads/manager.ts`](../garry-tool/src/threads/manager.ts) | The only part that starts agents. One thread is one piece of work: a branch, a worktree, an agent session and an event log. |
| Agent turn | [`threads/agent.ts`](../garry-tool/src/threads/agent.ts) | Spawns `claude -p` in the worktree and turns its `stream-json` output into thread events. |
| Agent context | [`registry/agent-context.ts`](../garry-tool/src/registry/agent-context.ts) | What the registry adds to the agent's system prompt: services, stacks, architecture, skills, team notes and memory. |
| Memory | [`garry/memory.ts`](../garry-tool/src/garry/memory.ts) | Notes saved with `/remember`, kept in the registry's `memory.json`. |
| `ThreadEvents` | [`threads/events.ts`](../garry-tool/src/threads/events.ts) | Stores each event, then hands it to whoever follows one thread (the live view) or all of them (the coordinators, push notifications). |
| `Publisher` | [`threads/publish.ts`](../garry-tool/src/threads/publish.ts) | Pushes a thread's branch and opens the pull request, within the project's push settings. |

`createGarryServer` ([`server/server.ts`](../garry-tool/src/server/server.ts)) builds one `ThreadManager`, gives it the agent context (`wireAgentContext` in [`server/layers-routes.ts`](../garry-tool/src/server/layers-routes.ts)), and builds `GarryQueue` and `Teams` on top of it. The coordinators never spawn a process themselves: they only call `create`, `join` and `send` on the `ThreadManager`, and they learn that an agent finished by listening to its events.

## The flow, step by step

### 1. The human starts work

There are four ways in, all over the local HTTP API (this computer, or a paired device):

- A message to Garry: `POST /api/garry/queue` ([`garry/routes.ts`](../garry-tool/src/garry/routes.ts)) adds it to `GarryQueue`. Without a `projectId` it goes to the project's first repository.
- A job in Build: `POST /api/threads` ([`threads/routes.ts`](../garry-tool/src/threads/routes.ts)) calls `ThreadManager.create` directly. Follow-ups go to `POST /api/threads/<id>/messages`, which calls `send`.
- A pair or a chain: `POST /api/pairs` and `POST /api/chains` ([`garry/team-routes.ts`](../garry-tool/src/garry/team-routes.ts)) call `Teams.startPair` and `Teams.startChain`.
- A slash command: `POST /api/garry/commands` runs `runCommand`. `/new` calls `ThreadManager.create`, `/pair` calls `Teams.startPair`, `/remember` writes to memory, and `/stop` stops the queue's running agent.

### 2. A coordinator asks `ThreadManager` for an agent

- `GarryQueue.pump` runs the next queued message only when no queued message is running at all. It reuses Garry's thread for that repository (`send`) or creates it the first time (`create`, titled `Garry: ...`). If you are talking to that same thread in Build at that moment, the queue waits for it. State is kept in `~/.garry/garry-queue.json`, and a message that was running when Garry stopped is marked failed on restart.
- `Teams.startPair` creates the writer thread. When the writer finishes, the reviewer is started with `join(writer, ..., "reviewer")`, so it works in the writer's worktree with a conversation of its own.
- `Teams.advance` starts a chain's next step with `join` on the previous step's thread (same working copy), or with `create` for the first step. State is kept in `~/.garry/garry-teams.json`.

### 3. `ThreadManager` prepares the worktree and spawns `claude -p`

- `create` makes a new branch, `<branchPrefix><slug>-<id>` (the prefix is `garry/` by default, [`threads/settings.ts`](../garry-tool/src/threads/settings.ts)), and a git worktree at `~/.garry/worktrees/<id>` from the repository's current `HEAD` (`addWorktree` in [`threads/git.ts`](../garry-tool/src/threads/git.ts)). Each thread gets its own worktree, so agents of different threads never edit the same files. `join` is the exception: the reviewer or the next chain step shares the worktree and branch of the thread it joins.
- `send` asks for the agent context of the repository and calls `runTurn`. If building the context throws, the agent still runs with Garry's own rules alone.
- `runTurn` spawns `claude -p <prompt> --output-format stream-json --verbose` in the worktree (the binary can be replaced with `GARRY_CLAUDE_BIN`), with:
  - `--permission-mode acceptEdits` and `--allowedTools` limited to reading, editing and read-only git (`DEFAULT_ALLOWED_TOOLS`). Claude Code accepts edits only inside the folder it runs in, the worktree, and the folders added to it;
  - a reviewer gets `--permission-mode default`, no `Edit` or `Write` in `--allowedTools`, and `Edit`, `Write` and `NotebookEdit` in `--disallowedTools`: it reads and reports, it cannot change the code (`toolsFor` in [`threads/agent.ts`](../garry-tool/src/threads/agent.ts));
  - `--disallowedTools` for `git push`, `gh pr` and `git remote`, so an agent can never publish, and for editing each skills folder it was given, so those stay read-only, and for reading `.env` files (`envRules`);
  - `--model` from the active routing profile: a reviewer runs on the model of the review stage, a writer or a chain step on the model of implement ([`server/agent-model.ts`](../garry-tool/src/server/agent-model.ts));
  - an environment without tokens, keys and passwords (`agentEnv`): GitHub's, Garry's, a registry's or a cloud's. What Claude Code signs in with (`ANTHROPIC_*`, `CLAUDE_*`) passes, and so do the repository's test keys from `.env.agents` ([`threads/agent-keys.ts`](../garry-tool/src/threads/agent-keys.ts));
  - `--append-system-prompt` with Garry's rules (stay in the worktree, do not commit or push, end with a summary and the line that says how the turn ended) followed by the agent context;
  - `--add-dir` for the folders of the skills it was given;
  - `--resume <sessionId>` on every follow-up, so a thread is one continuous conversation.
- `pnpm -C garry-tool real-agent` checks these limits against the real Claude Code (signed in; it spends a few cents and is not part of CI): an edit outside the worktree or in a skills folder is refused, a reviewer cannot edit, and a turn ends with the line Garry reads.
- Only one turn runs per thread: `send` refuses while the thread's agent is still working.

#### What the agent is told (agent context and memory)

`agentContext` builds the extra system prompt (at most 12,000 characters) from the repository's registry:

1. The repository, and the services of the registry's `catalog/` that live in it (matched by repository name or path).
2. The stacks the code is built with, resolved through the layers (project, repository, service; [`registry/layers.ts`](../garry-tool/src/registry/layers.ts)).
3. The architecture board: blocks and which one needs which.
4. The skills that the layers turn on, that are installed with a `SKILL.md` and that did not fail their audit, each with the path of its `SKILL.md`.
5. The team's notes for the project, the repository and each service.
6. Memory: every `/remember` entry, numbered, oldest first (`memoryPrompt`). Memory is stored in the registry's `memory.json` (up to 200 entries of up to 500 characters), so it travels with an exported project and reaches every agent in that project from its next turn.

The prompt does not include the contract files themselves (`remotes.json`, `events.json` and so on). Those reach a service through `garry sync`, which writes its slice into `.garry/` in the repository ([`sync/core.ts`](../garry-tool/src/sync/core.ts)). A worktree is a checkout of `HEAD`, so the agent sees them only if they are committed.

### 4. The agent's turn ends and the coordinators react

- While it runs, every line of `stream-json` becomes a thread event (`text`, `tool`, `tool_result`, `turn_end`). `ThreadEvents.emit` appends it to `~/.garry/threads/<id>/events.jsonl`, then hands it to the live view (server-sent events at `/api/threads/<id>/events`) and to every `subscribeAll` listener.
- When the process exits, `ThreadManager` stores the session id and emits a `status` event: `idle` if the turn succeeded, `error` if it did not.
- That `status` event is the signal every coordinator waits for:
  - `GarryQueue.finished` marks the message done or failed, keeps the agent's last text as Garry's reply, and starts the next message.
  - `Teams.ended` reads how the turn ended with `outcome`: `done`, `asks` (the last line ends with a question mark, `asksSomething` in [`status/status.ts`](../garry-tool/src/status/status.ts)) or `failed`. A writer that is done gets a review. A reviewer that answers `APPROVED` ends the pair. `CHANGES` sends the requested fixes back to the writer, until `maxRounds` (3 by default, 1 to 10). A chain step that is done starts the next step.
  - Anything other than `done`, or running out of rounds, sets the pair or chain to `needs-you`: it waits for the human.
  - The push notifier ([`status/push.ts`](../garry-tool/src/status/push.ts)) tells paired phones what changed.

### 5. The human reviews and publishes

Agents never commit or push. The human does that through `ThreadManager`:

- `diff` shows everything the thread changed since its base commit.
- `commit` commits the worktree as the user's git identity (or as Garry), and refuses files over the project's `maxFileTokens` limit (5000 by default, 0 turns the check off).
- `openPr` goes through `Publisher`: the project's `push` setting (`ask`, `allow` or `never`) decides whether a push may happen and whether it needs a confirmation. The branch is pushed (never forced), a repository is created on GitHub if there is none and you asked for one, and the pull request gets a QA assessment and, when needed, a QA label.
- `remove` stops the agent and deletes the worktree and branch, unless the thread only joined another thread's working copy.

## Who waits on whom

An arrow means "waits for". Every wait ends on a `status` event from `ThreadManager`, emitted when an agent's turn ends.

```mermaid
flowchart TD
  H([Human])

  subgraph Q[GarryQueue: one message at a time]
    Q1[queued message N]
    Q0[running message N-1]
    QB[same repository's thread busy in Build]
  end

  subgraph P[Teams: pair]
    PW[writer]
    PR[reviewer]
  end

  subgraph C[Teams: chain]
    CA[existing thread, with after]
    C1[step 1]
    C2[step 2]
    C3[step 3]
  end

  TM[[ThreadManager]]
  CL[claude -p in a worktree]

  Q1 -->|waits for| Q0
  Q1 -->|waits for| QB
  PR -->|waits for writer done| PW
  PW -->|waits for CHANGES| PR
  C1 -->|waits for| CA
  C2 -->|waits for step 1 done| C1
  C3 -->|waits for step 2 done| C2

  PW -.->|asks, fails or out of rounds: needs-you| H
  PR -.->|fails: needs-you| H
  C2 -.->|asks or fails: needs-you| H
  H -->|commit and pull request| TM

  Q0 --> TM
  PW --> TM
  PR -->|join, shares the writer's worktree| TM
  C2 -->|join, shares the previous step's worktree| TM
  TM -->|create, join, send| CL
  CL -->|status idle or error| TM
```

Rules behind the graph:

- The queue runs one message at a time across all repositories (`pump` returns while any item is running), and it also waits while the human's own turn on Garry's thread for that repository runs in Build.
- A thread never runs two turns at once (`send` throws while it is running). Agents that share a worktree take turns because `Teams` only starts the reviewer, or sends the writer its fixes, after the other one's turn ended, and a chain starts a step only when none of its steps is running.
- A chain started with `after` treats that existing thread as its first step and starts once it is done.
- `needs-you` stops a pair or a chain until the human acts: answering in the thread, adding a step, or stopping it.

## The feature pipeline

`garry feature <FEAT-id>` builds the SDLC plan and orders services producers first (`delegationOrder` in [`orchestrate/graph.ts`](../garry-tool/src/orchestrate/graph.ts)). By default it only prints each task (`DryRunDelegate`). With `--live`, or **Run with agents** on the feature's page, `PipelineRuns` ([`orchestrate/run.ts`](../garry-tool/src/orchestrate/run.ts)) runs each task as one turn of Claude Code through `LiveDelegate` and stops at the gates for a person. These turns use `runTurn` directly, with the same permissions and clean environment as Build, but they do not go through `ThreadManager`: a project's checks, limits and autonomy level apply to Build only. **Stop all** ends them too.
