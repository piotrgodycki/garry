import { acceptWork } from "../local/accept.js";
import type { ThreadManager } from "../threads/manager.js";
import { lastGate } from "../threads/gate.js";

/**
 * What Garry does by itself with work a reviewer approved, by the project's
 * autonomy level: 1 nothing, 2 a commit, 3 a commit and a draft pull request.
 * In a project that is not published, 2 and 3 accept the work locally instead.
 * Only with green checks, never a merge, and every step, taken or not, goes
 * into the work's log with the reason.
 */
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function afterApproval(threads: ThreadManager, threadId: string, task: string): Promise<void> {
  const t = threads.store.get(threadId);
  if (!t) return;
  const settings = threads.store.settings(t.projectId);
  const level = settings.autonomy;
  if (level < 2) return;
  if (threads.halted) return threads.note(t.id, "commit", false, "All agents are stopped, so Garry does nothing by itself.");
  if (!settings.gate) return threads.note(t.id, "commit", false, "Not committed: the project has no checks set, so nothing but the review proves the work.");
  const gate = lastGate(threads.store.events(t.id));
  if (!gate?.ok) return threads.note(t.id, "commit", false, "Not committed: the checks did not run green on this work.");

  try {
    threads.commit(t.id, task.trim().split("\n")[0].slice(0, 72));
  } catch (e) {
    return threads.note(t.id, "commit", false, `Not committed: ${why(e)}`);
  }
  threads.note(t.id, "commit", true, `Committed by Garry: the checks are green and the reviewer approved (autonomy ${level}).`);
  // not on GitHub: the work goes onto the project's own branch, so the next job builds on it
  if (threads.store.project(t.projectId)?.local) {
    try {
      acceptWork(threads, t.id);
    } catch (e) {
      return threads.note(t.id, "accept", false, `Not accepted: ${why(e)}`);
    }
    return threads.note(t.id, "accept", true, `Accepted by Garry into the local project (autonomy ${level}). Publishing it stays with you.`);
  }
  if (level < 3) return;

  try {
    await threads.openPr(t.id, undefined, undefined, false, undefined, true);
  } catch (e) {
    return threads.note(t.id, "pr", false, `No pull request opened: ${why(e)}`);
  }
  threads.note(t.id, "pr", true, "Draft pull request opened by Garry: the work is committed, checked and approved (autonomy 3). Merging stays with you.");
}
