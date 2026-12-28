import { join } from "node:path";
import { oversizedStaged, sizeMessage } from "../hooks/filesize.js";
import { runTurn, type RunningTurn, type TurnOptions } from "./agent.js";
import { ApprovalError, BusyError, FileSizeError, GateError, HaltedError } from "./errors.js";
import { isHalted, overBudget, setHalted } from "./limits.js";
import type { ProjectSettings } from "./settings.js";
import { agentKeys, gateAccess } from "./agent-keys.js";
import { ThreadEvents } from "./events.js";
import { gateFix, redGate, redInARow, runGate, type GateRunner, type RunningGate } from "./gate.js";
import { addWorktree, commitAll, diff, git, markersLeft, merging, removeWorktree, type Diff } from "./git.js";
import { Publisher, type OpenPrRequest, type PushPreview } from "./publish.js";
import { now, ThreadStore, type Project, type Thread, type ThreadEvent } from "./store.js";
import { asksSomething } from "../status/status.js";
import { turnOutcome } from "../status/outcome.js";

export { ApprovalError, BudgetError, FileSizeError, GateError, HaltedError, PushError } from "./errors.js";
export type { PushPreview } from "./publish.js";

/** What an agent in a repository is given on top of Garry's own rules (its layers). */
export type AgentContext = (projectId: string) => { prompt: string; dirs: string[] } | null;
export type TurnRunner = (opts: TurnOptions, onEvent: (e: ThreadEvent) => void) => RunningTurn;

export interface ThreadManagerOptions {
  runner?: TurnRunner;
  gate?: GateRunner;
  /** how long a minute of a turn's time limit lasts (tests shorten it) */
  minuteMs?: number;
  publisher?: (store: ThreadStore, events: ThreadEvents) => Publisher;
}

/** What the agent said last in its latest turn. */
function lastText(events: ThreadEvent[]): string {
  for (let i = events.length - 1; i >= 0 && events[i].type !== "user"; i--) {
    const e = events[i];
    if (e.type === "text") return e.text;
  }
  return "";
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "work";

/**
 * A thread is one piece of work: its own branch and worktree, an agent conversation
 * run turn by turn, and a log that the dashboard and the phone follow live.
 */
export class ThreadManager {
  context: AgentContext | null = null;
  /** skills a thread's agent gets for its role (a reviewer: the review skills), on top of what the layers give */
  roleSkills: ((t: Thread) => { prompt: string; dirs: string[] } | null) | null = null;
  /** the model a thread's agent runs on, by its role; nothing leaves the choice to Claude Code */
  model: ((t: Thread) => string | undefined) | null = null;

  private readonly running = new Map<string, RunningTurn>();
  /** threads whose turn ended and whose checks run now; they count as working until the checks are done */
  private readonly checking = new Map<string, RunningGate>();
  private readonly gate: GateRunner;
  /** messages whose turn waits for a free agent in their repository; their threads count as working */
  private readonly waiting: { threadId: string; text: string }[] = [];
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly minuteMs: number;
  private stopped: boolean;
  private readonly events: ThreadEvents;
  private readonly publisher: Publisher;
  private readonly runner: TurnRunner;

  constructor(
    readonly store = new ThreadStore(),
    { runner = runTurn, gate = runGate, minuteMs = 60_000, publisher = (s, e) => new Publisher(s, e) }: ThreadManagerOptions = {},
  ) {
    this.events = new ThreadEvents(store);
    this.publisher = publisher(store, this.events);
    this.runner = runner;
    this.gate = gate;
    this.minuteMs = minuteMs;
    this.stopped = isHalted(store);
  }

  subscribe(threadId: string, fn: (e: ThreadEvent) => void): () => void {
    return this.events.subscribe(threadId, fn);
  }

  subscribeAll(fn: (threadId: string, e: ThreadEvent) => void): () => void {
    return this.events.subscribeAll(fn);
  }

  create(projectId: string, prompt: string, title?: string, kind?: Thread["kind"]): Thread {
    const project = this.store.project(projectId);
    if (!project) throw new Error("unknown project");
    if (!prompt.trim()) throw new Error("the prompt is empty");
    // refused before a branch and a worktree are made for nothing
    const refused = this.refusal(projectId);
    if (refused) throw refused;
    const id = this.store.newId();
    const name = (title?.trim() || prompt.trim().split("\n")[0]).slice(0, 80);
    const branch = `${this.store.settings(projectId).branchPrefix}${slug(name)}-${id}`;
    const worktree = join(this.store.root, "worktrees", id);
    const baseSha = addWorktree(project.path, worktree, branch);
    this.store.save({
      id,
      projectId,
      title: name,
      status: "idle",
      branch,
      worktree,
      baseSha,
      sessionId: null,
      createdAt: now(),
      updatedAt: now(),
      ...(kind ? { kind } : {}),
    });
    this.send(id, prompt);
    return this.store.get(id)!;
  }

  /**
   * Takes a repository off Garry's list. Its folder is not touched, and the work Garry has
   * for it (its copies, branches and conversations) is kept: adding the folder again brings it back.
   */
  forget(projectId: string): { project: Project; jobs: number } {
    const project = this.store.project(projectId);
    if (!project) throw new Error("unknown project");
    const jobs = this.store.threads(projectId);
    if (jobs.some((t) => this.isRunning(t.id))) throw new BusyError(`an agent is still working in ${project.name}: stop it or let it finish first`);
    this.store.removeProject(projectId);
    return { project, jobs: jobs.length };
  }

  /** Another agent in a thread's working copy (a reviewer, or the next step of a chain), with a conversation of its own. */
  join(threadId: string, prompt: string, title: string, role: "reviewer" | "step"): Thread {
    const owner = this.mustGet(threadId);
    const root = owner.sharesWith ? this.mustGet(owner.sharesWith) : owner;
    if (!prompt.trim()) throw new Error("the prompt is empty");
    const t = this.store.save({
      ...root,
      id: this.store.newId(),
      title: title.trim().slice(0, 80),
      status: "idle",
      sessionId: null,
      createdAt: now(),
      updatedAt: now(),
      commit: undefined,
      accepted: undefined,
      pr: undefined,
      sharesWith: root.id,
      role,
    });
    this.send(t.id, prompt);
    return this.store.get(t.id)!;
  }

  /** auto marks a message Garry sends itself (the red checks), so it is not counted as a person's. */
  send(threadId: string, text: string, auto?: "gate"): void {
    const t = this.mustGet(threadId);
    if (this.isRunning(threadId)) throw new Error("the agent is still working on this thread");
    if (!text.trim()) throw new Error("the message is empty");
    const refused = this.refusal(t.projectId);
    if (refused) {
      if (!(refused instanceof HaltedError)) this.events.emit(t.id, { type: "error", message: refused.message, at: now() });
      throw refused;
    }
    this.events.emit(t.id, { type: "user", text, at: now(), ...(auto ? { auto } : {}) });
    this.setStatus(t, "running");
    if (this.full(t.projectId)) this.waiting.push({ threadId: t.id, text });
    else this.start(t, text);
  }

  private start(t: Thread, text: string): void {
    const ctx = this.withRoleSkills(t, this.contextFor(t.projectId));
    const turn = this.runner(
      {
        cwd: t.worktree,
        prompt: text,
        sessionId: t.sessionId,
        context: ctx?.prompt,
        addDirs: ctx?.dirs,
        role: t.role,
        model: this.modelFor(t),
        ...this.costOptions(t.projectId),
        ...this.keysFor(t.projectId),
      },
      (e) => this.events.emit(t.id, e),
    );
    this.running.set(t.id, turn);
    const minutes = this.settingsOr(t.projectId)?.turnMinutes ?? 0;
    if (minutes)
      this.timers.set(
        t.id,
        setTimeout(() => {
          this.events.emit(t.id, {
            type: "error",
            message: `The turn ran longer than ${minutes} minute${minutes === 1 ? "" : "s"} and was stopped.`,
            at: now(),
          });
          this.stop(t.id);
        }, minutes * this.minuteMs).unref(),
      );
    void turn.done.then(({ ok, sessionId }) => {
      this.running.delete(t.id);
      clearTimeout(this.timers.get(t.id));
      this.timers.delete(t.id);
      const latest = this.store.get(t.id) ?? t;
      latest.sessionId = sessionId ?? latest.sessionId;
      if (ok && this.check(latest)) return;
      this.setStatus(latest, ok ? "idle" : "error");
    });
  }

  /** A person's yes or no to the action an agent asked approval for: recorded, then the agent is told. */
  decide(threadId: string, approved: boolean, note = ""): void {
    const t = this.mustIdle(threadId);
    const asked = turnOutcome(lastText(this.store.events(t.id)));
    if (asked.kind !== "approve") throw new ApprovalError("this work is not waiting for a yes");
    const refused = this.refusal(t.projectId);
    if (refused) throw refused;
    const why = note.trim().slice(0, 500);
    this.events.emit(t.id, { type: "approval", request: asked.detail, approved, ...(why ? { note: why } : {}), at: now() });
    this.send(
      t.id,
      approved
        ? `Approved: go ahead with ${asked.detail}.${why ? ` ${why}` : ""}`
        : `Declined: do not ${asked.detail}.${why ? ` ${why}` : ""} Go on without it, or say what you need instead.`,
    );
  }

  /** Records a step Garry took, or did not take, by itself, with the reason. */
  note(threadId: string, step: "commit" | "pr" | "accept", done: boolean, reason: string): void {
    this.record(threadId, { type: "auto", step, done, reason, at: now() });
  }

  /** Puts a line in a thread's log. */
  record(threadId: string, e: ThreadEvent): void {
    this.events.emit(threadId, e);
  }

  stop(threadId: string): boolean {
    const gate = this.checking.get(threadId);
    if (gate) return (gate.stop(), true);
    const queued = this.waiting.findIndex((w) => w.threadId === threadId);
    if (queued >= 0) {
      this.waiting.splice(queued, 1);
      this.events.emit(threadId, { type: "turn_end", ok: false, at: now() });
      this.setStatus(this.mustGet(threadId), "error");
      return true;
    }
    const turn = this.running.get(threadId);
    if (!turn) return false;
    turn.child.kill("SIGINT");
    setTimeout(() => turn.child.exitCode === null && turn.child.kill("SIGKILL"), 5000).unref();
    return true;
  }

  isRunning(threadId: string): boolean {
    return this.running.has(threadId) || this.checking.has(threadId) || this.isWaiting(threadId);
  }

  /** Its message is in, and its turn starts when an agent of its repository is free. */
  isWaiting(threadId: string): boolean {
    return this.waiting.some((w) => w.threadId === threadId);
  }

  /** A person stopped all agents: nothing starts until they resume. Kept across a restart. */
  get halted(): boolean {
    return this.stopped;
  }

  /** Stops every agent, its checks and what waits, and keeps anything from starting; returns how many were stopped. */
  haltAll(): number {
    this.stopped = true;
    setHalted(this.store, true);
    const ids = [...new Set([...this.waiting.map((w) => w.threadId), ...this.checking.keys(), ...this.running.keys()])];
    return ids.filter((id) => this.stop(id)).length;
  }

  resume(): void {
    this.stopped = false;
    setHalted(this.store, false);
  }

  diff(threadId: string): Diff {
    const t = this.mustGet(threadId);
    return diff(t.worktree, t.baseSha);
  }

  /** Red checks refuse a commit unless a person says to make it anyway. */
  commit(threadId: string, message: string, ignoreChecks = false): Thread {
    const t = this.mustIdle(threadId);
    if (!ignoreChecks && redGate(this.store.events(t.id))) throw new GateError("the checks are red: let the agent fix them, or commit anyway");
    const merge = merging(t.worktree);
    if (!merge && !git(t.worktree, ["status", "--porcelain"]).trim()) throw new Error("nothing to commit");
    const left = merge ? markersLeft(t.worktree) : [];
    if (left.length) throw new BusyError(`conflict markers are still in ${left.join(", ")}: let the agent finish, or edit them in Files`);
    const max = this.store.settings(t.projectId).maxFileTokens;
    t.commit = commitAll(t.worktree, message.trim() || t.title, () => {
      const over = max ? oversizedStaged(t.worktree, max) : [];
      if (over.length) throw new FileSizeError(sizeMessage(over, max));
    });
    delete t.accepted;
    this.store.save(t);
    this.events.emit(t.id, { type: "git", action: "commit", detail: t.commit, at: now() });
    return t;
  }

  pushPreview(threadId: string): Promise<PushPreview> {
    return this.publisher.preview(this.mustGet(threadId));
  }

  openPr(threadId: string, title?: string, body?: string, confirmed = false, create?: OpenPrRequest["create"], draft?: boolean): Promise<Thread> {
    return this.publisher.openPr(this.mustIdle(threadId), { title, body, confirmed, create, draft });
  }

  remove(threadId: string): void {
    const t = this.mustGet(threadId);
    this.stop(threadId);
    const project = this.store.project(t.projectId);
    // an agent that joined another's working copy leaves it to its owner
    if (project && !t.sharesWith) removeWorktree(project.path, t.worktree, t.branch);
    t.status = "idle";
    this.store.save(t);
  }

  /**
   * Runs the project's checks on what the agent just changed; true when they started. A red
   * result goes back to the agent a few times, then the thread waits for a person.
   */
  private check(t: Thread): boolean {
    let command = "";
    let retries = 0;
    let sandbox: ProjectSettings["gateSandbox"] = "off";
    try {
      ({ gate: command, gateRetries: retries, gateSandbox: sandbox } = this.store.settings(t.projectId));
      // a reviewer changes nothing, a question waits for its answer, and untouched work has nothing to check
      if (!command || t.role === "reviewer" || asksSomething(lastText(this.store.events(t.id)))) return false;
      if (!git(t.worktree, ["status", "--porcelain"]).trim() && git(t.worktree, ["rev-parse", "HEAD"]).trim() === t.baseSha) return false;
    } catch {
      return false;
    }
    this.store.save(t);
    const gate = this.gate({ cwd: t.worktree, command, baseSha: t.baseSha, sandbox, ...gateAccess(this.store.project(t.projectId)!.path) });
    this.checking.set(t.id, gate);
    void gate.done.then((r) => {
      this.checking.delete(t.id);
      const latest = this.store.get(t.id) ?? t;
      this.events.emit(t.id, { type: "gate", ok: r.ok, output: r.output, seconds: r.seconds, at: now() });
      if (!r.ok && !r.stopped && redInARow(this.store.events(t.id)) <= retries) {
        try {
          return this.send(t.id, gateFix(command, r.output), "gate");
        } catch {
          // the thread is gone or cannot take a message: it waits for a person
        }
      }
      this.setStatus(latest, "idle");
    });
    return true;
  }

  private setStatus(t: Thread, status: Thread["status"]): void {
    t.status = status;
    this.store.save(t);
    this.events.emit(t.id, { type: "status", status, at: now() });
    if (status !== "running") this.drain();
  }

  /** Why no work may start in a repository now: all agents are stopped, or the day's budget is spent. */
  private refusal(projectId: string): Error | null {
    if (this.stopped) return new HaltedError("all agents are stopped: resume Garry first");
    return overBudget(this.store, projectId);
  }

  private settingsOr(projectId: string) {
    try {
      return this.store.settings(projectId);
    } catch {
      return null;
    }
  }

  /** As many agents work in the repository as its settings allow. */
  private full(projectId: string): boolean {
    const max = this.settingsOr(projectId)?.maxAgents ?? 0;
    if (!max) return false;
    const busy = [...this.running.keys(), ...this.checking.keys()].filter((id) => this.store.get(id)?.projectId === projectId).length;
    return busy >= max;
  }

  /** An agent is free again: the turns that waited for one start, oldest first. */
  private drain(): void {
    for (let i = 0; i < this.waiting.length;) {
      const w = this.waiting[i];
      const t = this.store.get(w.threadId);
      if (t && this.full(t.projectId)) i++;
      else {
        this.waiting.splice(i, 1);
        if (t) this.start(t, w.text);
      }
    }
  }

  /** A broken layer or registry never keeps an agent from working: it runs with Garry's rules alone. */
  private contextFor(projectId: string) {
    try {
      return this.context?.(projectId) ?? null;
    } catch {
      return null;
    }
  }

  private withRoleSkills(t: Thread, ctx: { prompt: string; dirs: string[] } | null) {
    let extra: { prompt: string; dirs: string[] } | null = null;
    try {
      extra = this.roleSkills?.(t) ?? null;
    } catch {
      // a broken skills folder never keeps an agent from working
    }
    if (!extra) return ctx;
    return { prompt: [ctx?.prompt, extra.prompt].filter(Boolean).join("\n\n"), dirs: [...new Set([...(ctx?.dirs ?? []), ...extra.dirs])] };
  }

  /** What the project's settings say about who pays for a turn and when it stops. */
  private costOptions(projectId: string): Pick<TurnOptions, "planOnly" | "maxBudgetUsd" | "effort"> {
    const s = this.settingsOr(projectId);
    if (!s) return {};
    return { planOnly: s.billing === "plan", maxBudgetUsd: s.turnBudgetUsd || undefined, effort: s.effort || undefined };
  }

  /** The repository's test keys, read again for every turn. */
  private keysFor(projectId: string): Pick<TurnOptions, "repo" | "keys"> {
    const repo = this.store.project(projectId)?.path;
    return repo ? { repo, keys: agentKeys(repo)?.keys } : {};
  }

  private modelFor(t: Thread): string | undefined {
    try {
      return this.model?.(t) || undefined;
    } catch {
      return undefined;
    }
  }

  private mustGet(threadId: string): Thread {
    const t = this.store.get(threadId);
    if (!t) throw new Error("unknown thread");
    return t;
  }

  private mustIdle(threadId: string): Thread {
    if (this.isRunning(threadId)) throw new Error("wait for the agent to finish");
    return this.mustGet(threadId);
  }
}
