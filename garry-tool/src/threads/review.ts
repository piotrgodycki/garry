import type { ThreadManager } from "./manager.js";
import type { Thread, ThreadStore } from "./store.js";

/**
 * The full quality review of a repository: Garry only reminds that it is due.
 * A person starts it, so no agent runs, and nothing of the plan's limit is used,
 * until someone asks.
 */
export class ReviewError extends Error {
  readonly status = 409;
}

export interface ReviewDue {
  due: boolean;
  /** how often the repository wants one, in days; 0 is no reminder */
  everyDays: number;
  /** when the last one was started */
  last?: string;
  lastThreadId?: string;
}

export const REVIEW_TITLE = "Quality review";

export const REVIEW_PROMPT = `Do a full quality review of this repository, at the commit it is on now. Write the full commit down first: every result ties to it.

If the quality-review skill is available to you, follow it. In any case:

1. Read how the repository wants to be worked on (README, CONTRIBUTING, CLAUDE.md or AGENTS.md) and run its own checks on a clean checkout. A check that fails is already a finding.
2. Classify what is here by technical area before you look for anything, and stay within the areas you can judge.
3. Collect candidates with the repository's own tools first, then by reading the code.
4. A candidate is a finding only with a reproduction you ran: a command, a test or a script, and what it printed. No reproduction means no finding. Say so and drop it, or list it as a question.
5. Do not change the code of the repository, and do not fix what you find. The only files you write are the report and the evidence, under quality/runs/<date>-<short commit>/.
6. Write report.md there: the commit, what you ran, the findings by priority (P1 to P4) with where, why it matters and the reproduction, and what you rejected and why.

Open no issue and no pull request. End by summarizing the findings in a few lines and asking the person which of them to act on, with "GARRY: ask" on the last line as usual.`;

const reviews = (store: ThreadStore, projectId: string): Thread[] =>
  store
    .threads(projectId)
    .filter((t) => t.kind === "quality-review")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export function reviewDue(store: ThreadStore, projectId: string, now = new Date()): ReviewDue {
  // a project that is not published yet is still being made: the reminder starts with its first version
  const everyDays = store.project(projectId)?.local ? 0 : store.settings(projectId).reviewEveryDays;
  const last = reviews(store, projectId)[0];
  const age = last ? (now.getTime() - new Date(last.createdAt).getTime()) / 86_400_000 : Infinity;
  return { due: everyDays > 0 && age >= everyDays, everyDays, ...(last ? { last: last.createdAt, lastThreadId: last.id } : {}) };
}

/** Starts the review as work of its own, under the repository's limits like any other. */
export function startReview(threads: ThreadManager, projectId: string): Thread {
  const state = reviewDue(threads.store, projectId);
  if (state.last && !state.due && state.everyDays > 0)
    throw new ReviewError(`this repository was reviewed on ${state.last.slice(0, 10)}; the next review is due ${state.everyDays} days after that`);
  return threads.create(projectId, REVIEW_PROMPT, REVIEW_TITLE, "quality-review");
}
