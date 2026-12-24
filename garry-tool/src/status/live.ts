import { gateSummary } from "../threads/gate.js";
import type { ThreadManager } from "../threads/manager.js";
import type { Thread, ThreadEvent } from "../threads/store.js";
import { asksSomething } from "./status.js";
import { turnOutcome } from "./outcome.js";

/**
 * Every agent as a lane on a timeline, built from the threads' event logs. A
 * turn is work; what follows it is a question (wait), a stop (fail) or work to
 * review (done) until you answer. A commit or pull request ends the lane.
 */

export type LiveState = "work" | "wait" | "fail" | "done";

export interface LiveSegment {
  state: LiveState;
  from: string;
  /** null while it still goes on */
  to: string | null;
  /** what the stretch was: your message for work, the question or the problem after it */
  label: string;
}

export interface LiveLane {
  threadId: string;
  title: string;
  projectId: string;
  project: string;
  /** where the lane is now; null once shipped (committed or a pull request) */
  state: LiveState | null;
  segments: LiveSegment[];
  costUsd: number;
  turns: number;
  tools: number;
  doing: string | null;
  /** a reviewer of another agent's work, or a step of a chain; none for work you started */
  role?: "reviewer" | "step";
  /** the action it waits for a person's yes on */
  approval?: string;
  startedAt: string;
  updatedAt: string;
}

export interface LiveAsk {
  threadId: string;
  title: string;
  project: string;
  kind: "question" | "approval" | "stopped";
  /** the agent's own words: its question, the action it wants a yes for, or what went wrong */
  text: string;
  at: string;
}

export interface LiveView {
  now: string;
  lanes: LiveLane[];
  needsYou: LiveAsk[];
  spentToday: number;
  /** a person stopped all agents; nothing starts until they resume */
  halted: boolean;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const firstLine = (s: string) => s.trim().split(/\n+/)[0] ?? "";

export function laneOf(t: Thread, project: string, events: ThreadEvent[], running: boolean, waiting = false): LiveLane {
  const segments: LiveSegment[] = [];
  const open = () => (segments.length && segments[segments.length - 1].to === null ? segments[segments.length - 1] : null);
  const close = (at: string) => {
    const s = open();
    if (s) s.to = at;
  };
  let costUsd = 0;
  let turns = 0;
  let tools = 0;
  let doing: string | null = null;
  let said = "";
  let failure = "";
  let shipped = false;
  let approval: string | undefined;
  for (const e of events) {
    if (e.type === "user") {
      close(e.at);
      segments.push({ state: "work", from: e.at, to: null, label: clip(firstLine(e.text), 120) });
      said = "";
      approval = undefined;
      failure = "";
      doing = null;
      shipped = false;
    } else if (e.type === "tool") {
      tools++;
      doing = clip(`${e.name} ${e.summary}`.trim(), 120);
    } else if (e.type === "text") {
      said = e.text;
    } else if (e.type === "tool_result" && !e.ok) {
      failure = e.preview;
    } else if (e.type === "error") {
      failure = e.message;
    } else if (e.type === "turn_end") {
      turns++;
      costUsd += e.costUsd ?? 0;
      close(e.at);
      doing = null;
      if (!e.ok) segments.push({ state: "fail", from: e.at, to: null, label: clip(firstLine(failure) || "Stopped before finishing", 300) });
      else if (asksSomething(said)) {
        const o = turnOutcome(said);
        if (o.kind === "approve") approval = o.detail;
        segments.push({ state: "wait", from: e.at, to: null, label: clip(o.kind === "none" ? (said.trim().split(/\n+/).pop() ?? "") : o.detail, 400) });
      } else segments.push({ state: "done", from: e.at, to: null, label: "Ready for your review" });
    } else if (e.type === "gate") {
      // the project's checks have the last word on a turn that looked fine
      close(e.at);
      segments.push(
        e.ok
          ? { state: "done", from: e.at, to: null, label: "Ready for your review" }
          : { state: "fail", from: e.at, to: null, label: clip(`The checks are red: ${gateSummary(e.output) || "look at what they printed"}`, 300) },
      );
    } else if (e.type === "git") {
      close(e.at);
      shipped = true;
    }
  }
  // a turn that is not running any more but never ended: the agent was cut off
  const last = open();
  if (last?.state === "work" && !running) {
    last.to = t.updatedAt > last.from ? t.updatedAt : last.from;
    segments.push({ state: "fail", from: last.to, to: null, label: clip(firstLine(failure) || "Stopped before finishing", 300) });
  }
  // the thread itself ended in an error after a turn that looked fine
  const tail = open();
  // a finished turn in a thread that still counts as working: its checks run now
  if (tail?.state === "done" && running) Object.assign(tail, { state: "work", label: "Running the checks" });
  if (tail?.state === "done" && t.status === "error")
    Object.assign(tail, { state: "fail", label: clip(firstLine(failure) || "Stopped before finishing", 300) });
  if (t.pr || t.commit) shipped = true;
  if (shipped) close(t.updatedAt);
  const now = open();
  return {
    threadId: t.id,
    title: t.title,
    projectId: t.projectId,
    project,
    state: shipped ? null : (now?.state ?? null),
    segments,
    costUsd,
    turns,
    tools,
    doing: waiting ? "Waiting for a free agent" : running ? doing : null,
    role: t.role,
    ...(approval && now?.state === "wait" ? { approval } : {}),
    startedAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

/**
 * Lanes touched since `since`, plus any still waiting or working; those that
 * need you first, then working, then the rest, newest first.
 */
export function liveView(threads: ThreadManager, threadIds: Set<string>, since: Date, now = new Date()): LiveView {
  const names = new Map(threads.store.projects().map((p) => [p.id, p.name]));
  const order: Record<LiveState, number> = { wait: 0, fail: 0, work: 1, done: 2 };
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  let spentToday = 0;
  const lanes = threads.store
    .threads()
    .filter((t) => threadIds.has(t.id))
    .map((t) => {
      const events = threads.store.events(t.id);
      for (const e of events) if (e.type === "turn_end" && e.costUsd && new Date(e.at) >= day) spentToday += e.costUsd;
      return laneOf(t, names.get(t.projectId) ?? "", events, threads.isRunning(t.id), threads.isWaiting(t.id));
    })
    .filter((l) => (l.state !== null && l.state !== "done") || new Date(l.updatedAt) >= since)
    .sort((a, b) => (a.state ? order[a.state] : 3) - (b.state ? order[b.state] : 3) || b.updatedAt.localeCompare(a.updatedAt));
  const needsYou = lanes
    .filter((l) => l.state === "wait" || l.state === "fail")
    .map((l) => {
      const s = l.segments[l.segments.length - 1];
      return {
        threadId: l.threadId,
        title: l.title,
        project: l.project,
        kind: l.approval ? "approval" : l.state === "wait" ? "question" : "stopped",
        text: s.label,
        at: s.from,
      } satisfies LiveAsk;
    })
    .sort((a, b) => a.at.localeCompare(b.at));
  return { now: now.toISOString(), lanes, needsYou, spentToday, halted: threads.halted };
}
