import type { ThreadManager } from "../threads/manager.js";
import type { Thread, ThreadEvent } from "../threads/store.js";
import { gateSummary, lastGate } from "../threads/gate.js";
import { turnOutcome } from "./outcome.js";

/**
 * One status for the Mac menu bar, the iPhone app and the dashboard, derived
 * from the threads' event logs. needs-you is a question or a stop on an error;
 * done is work waiting for review, not committed yet.
 */

export type GarryState = "idle" | "working" | "needs-you" | "done";

export interface StatusItem {
  threadId: string;
  title: string;
  projectId: string;
  state: Exclude<GarryState, "idle">;
  /** one line: what it is doing, what it asks, or that it is ready */
  detail: string;
  /** the action an agent wants a person's yes for, when that is what it waits on */
  approval?: string;
  at: string;
}

export interface GarryStatus {
  state: GarryState;
  counts: { needsYou: number; working: number; done: number };
  items: StatusItem[];
  /** a person stopped all agents; nothing starts until they resume */
  halted: boolean;
}

const clip = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function lastTurn(events: ThreadEvent[]): { ended: boolean; ok: boolean; text: string; at: string } | null {
  let end = -1;
  for (let i = events.length - 1; i >= 0; i--)
    if (events[i].type === "turn_end") {
      end = i;
      break;
    }
  if (end < 0) return null;
  const e = events[end] as Extract<ThreadEvent, { type: "turn_end" }>;
  let text = "";
  for (let i = end - 1; i >= 0 && events[i].type !== "user"; i--) {
    const ev = events[i];
    if (ev.type === "text") {
      text = ev.text;
      break;
    }
  }
  return { ended: true, ok: e.ok, text, at: e.at };
}

/** What Garry or the agent's own process said went wrong in the latest turn, if anything. */
function whyStopped(events: ThreadEvent[]): string {
  for (let i = events.length - 1; i >= 0 && events[i].type !== "user"; i--) {
    const e = events[i];
    if (e.type === "error") return e.message;
  }
  return "";
}

/** A turn that waits for a person: the agent says so on its last line, or its last sentence is a question. */
export function asksSomething(text: string): boolean {
  // the agent's own word on how the turn ended wins over guessing from punctuation
  const said = turnOutcome(text);
  if (said.kind !== "none") return said.kind !== "done";
  const last = text.trim().split(/\n+/).filter(Boolean).pop() ?? "";
  return /\?\s*\**\s*$/.test(last);
}

export function threadState(t: Thread, events: ThreadEvent[], running: boolean, waiting = false): StatusItem | null {
  const base = { threadId: t.id, title: t.title, projectId: t.projectId };
  if (waiting) return { ...base, state: "working", detail: "Waiting for a free agent", at: t.updatedAt };
  if (running) {
    const tool = [...events].reverse().find((e) => e.type === "tool") as Extract<ThreadEvent, { type: "tool" }> | undefined;
    return { ...base, state: "working", detail: tool ? clip(`${tool.name} ${tool.summary}`) : "Working", at: t.updatedAt };
  }
  if (t.pr || t.commit) return null;
  // a turn that never ended while nothing runs it: the agent was cut off
  const lastUser = events.map((e) => e.type).lastIndexOf("user");
  if (lastUser > events.map((e) => e.type).lastIndexOf("turn_end"))
    return { ...base, state: "needs-you", detail: "Stopped before finishing: look at what happened", at: t.updatedAt };
  const turn = lastTurn(events);
  if (!turn) return null;
  if (!turn.ok || t.status === "error")
    return { ...base, state: "needs-you", detail: clip(whyStopped(events) || "Stopped before finishing: look at what happened"), at: turn.at };
  if (asksSomething(turn.text)) {
    const said = turnOutcome(turn.text);
    if (said.kind === "approve") return { ...base, state: "needs-you", detail: clip(`Wants your yes: ${said.detail}`), approval: said.detail, at: turn.at };
    return { ...base, state: "needs-you", detail: clip(said.kind === "ask" ? said.detail : (turn.text.trim().split(/\n+/).pop() ?? "")), at: turn.at };
  }
  const gate = lastGate(events);
  if (gate && !gate.ok)
    return { ...base, state: "needs-you", detail: clip(`The checks are red: ${gateSummary(gate.output) || "look at what they printed"}`), at: gate.at };
  return { ...base, state: "done", detail: "Ready for your review", at: turn.at };
}

export function garryStatus(threads: ThreadManager, threadIds?: Set<string>): GarryStatus {
  const order: Record<StatusItem["state"], number> = { "needs-you": 0, working: 1, done: 2 };
  const items = threads.store
    .threads()
    .filter((t) => !threadIds || threadIds.has(t.id))
    .map((t) => threadState(t, threads.store.events(t.id), threads.isRunning(t.id), threads.isWaiting(t.id)))
    .filter((i): i is StatusItem => i !== null)
    .sort((a, b) => order[a.state] - order[b.state] || b.at.localeCompare(a.at));
  const counts = {
    needsYou: items.filter((i) => i.state === "needs-you").length,
    working: items.filter((i) => i.state === "working").length,
    done: items.filter((i) => i.state === "done").length,
  };
  const state: GarryState = counts.needsYou ? "needs-you" : counts.working ? "working" : counts.done ? "done" : "idle";
  return { state, counts, items, halted: threads.halted };
}

/**
 * What is worth a notification: a thread that newly needs you or is newly
 * ready. Working is not news; the menu bar already shows it.
 */
export function statusChanges(prev: GarryStatus | null, next: GarryStatus): StatusItem[] {
  const before = new Map((prev?.items ?? []).map((i) => [i.threadId, i]));
  return next.items.filter((i) => {
    if (i.state === "working") return false;
    const was = before.get(i.threadId);
    // a new question in the same thread counts again
    return !was || was.state !== i.state || was.at !== i.at;
  });
}
