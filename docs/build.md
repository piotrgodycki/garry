# Build with agents

Garry is where you work on code with agents. Open **Build** in the dashboard, the
desktop app or the phone app. **Start a job**: pick the repository, say what
should change, and choose who works on it. **Your jobs** lists every job in one
list, what needs you first, with filters (needs you, working, ready to review,
done). Adding a repository and the feature pipeline are buttons in the header.

- every piece of work gets its own branch and git worktree
  (`garry/<what>-<id>`), so your own checkout is never touched;
- you follow the agent live: what it reads, edits and runs, and its answers; you
  reply to steer it, or stop it;
- a project can have **checks**: one command (types, lint, tests) that Garry
  runs after every turn of an agent. A red result goes back to the agent to
  fix, a few times, before anyone is told the work is ready; checks that stay
  red make the work need you ([details](./project-settings.md));
- an agent says how each turn ended: done, a question for you, or a request
  for your yes before a step that cannot be undone. You answer on Live or on
  the phone, and the answer is kept in the work's log;
- each repository sets its limits (time for a turn, agents at once, a budget
  for the day) and how far Garry goes by itself: nothing, a commit of work that
  passed the checks and a review, or a draft pull request as well. It never
  merges. **Stop all** stops every agent at once. See
  [Project settings](./project-settings.md);
- the diff shows everything it changed; **Commit**, then **Open pull request**
  (CI, the AI review and screenshots take it from there, and when the change
  needs a person to try it, the pull request gets the **needs human QA** label and
  a checklist of what to check). Garry asks before every push, showing the
  branch, the remote and the commits; each project can change that (ask, allow,
  never), its base branch, branch prefix and protected branches (Push and branch
  settings), and agents themselves can never push. A repository not on GitHub
  yet gets one named as it is in Garry (private, yours or an organization's),
  created only when you say yes, before the pull request or from its settings;
- **Files** (its own tab) works like a code editor: an explorer of the registry,
  each repo and each piece of work in progress, files open in tabs, Cmd/Ctrl+S
  saves, and a terminal along the bottom (Ctrl+`) opens a shell in that folder.
  Your edits land in the same diff. A worktree is read only while its agent
  works, and a file changed on disk since you opened it is not overwritten. A
  changed file in a piece of work's diff opens straight in Files. Files and the
  terminal open on this computer only, never on a paired phone; a company can
  turn the terminal off with `GARRY_TERMINAL=off`.

## A project that is only on this computer

A project can start here, from scratch, with nothing on GitHub. **New project** on Build
asks what you are making (a website, a web app, an API, a mobile app, microfrontends, a
tool or something else), shows the structure that follows from it, and then asks for the
stack, a name and a sentence about it. Garry makes a folder (`~/Garry/<name>`) with its
own Git history and an `AGENTS.md` holding those answers, and writes the first job for
you to read before it starts. `garry repos new <name>` does the same from the terminal.
Until you publish it:

- finished work is **accepted into the project** instead of opened as a pull request.
  Its commits go onto the project's own branch, in its folder, and the next job
  builds on them. At autonomy 2 and 3 Garry accepts the work of a pair itself, once
  the checks are green and the reviewer approved;
- when two jobs change the same lines, accepting is refused and names the files.
  **Let the agent settle it** gives the conflict to the work's own agent; you review
  the result, commit it and accept it. Files with conflict markers left cannot be
  committed. Your own unsaved edits in the folder are never overwritten;
- nothing can be pushed: no pull request and no repository on GitHub.

When a version is good enough, **Publish to GitHub** on Build shows that version: its
commits, the checks' result on exactly that version, and the work that is not in it. On your yes,
Garry pushes it to a repository it makes (private unless you say otherwise) or to an
empty one you made. A repository with commits of its own is refused, never
overwritten. From then on the project works like any other: every change is a pull
request. Publishing is done on this computer only.

## Who works on a job

- **One agent**: it makes the change on its own branch.
- **Agent and reviewer** (a pair): one agent writes; each time it finishes, a
  reviewer agent reads its changes and answers APPROVED, or CHANGES with what
  to fix. The writer gets the fixes as its next message and the reviewer looks
  again, up to the number of rounds you pick (1 to 5); out of rounds, or when
  the writer asks you something, the pair waits for you.
- **Several steps** (a chain): steps in the order you set, each its own agent,
  the next starting when the one before is done and building on its work.
  Steps that have not started can be moved, dropped and added to (Build, Your
  jobs), a chain can be stopped after the step that runs, and any piece of work can be handed on to another agent
  from its own page (**Then another agent**). A step that asks you something
  pauses the chain until your answer's turn ends well.

Live shows every agent of a pair or chain as its own lane, the reviewer with
the reviewer's icon.

The agent is [Claude Code](https://docs.claude.com/en/docs/claude-code) on your
own Claude plan, run on the computer that runs Garry: install it and sign in once
(`claude`). No API key is needed. It may read, edit and write files in the
worktree and run read-only git commands; anything else it asks for is refused for
now (approving commands is the next step).

Projects are git repositories on that computer: `garry serve` adds the one it
starts in, the desktop app adds the folder you open, and **Add a repository** on
Build (or `garry repos add <path>`) adds any other folder by its path, or imports
one from GitHub. **Remove** there (or `garry repos remove <name>`) takes a
repository off the list and nothing else: the folder is not touched, the work
Garry has for it is kept, and adding the folder again brings it back. A
repository an agent is working in is not removed. Your phone can start and steer work once it is paired, but
only this computer can add folders, open and edit files, or discard work.

What stands between an agent's change and your repository (the checks, the reviewer and its skills, the gates, the limits) is in [Quality](./quality.md).
