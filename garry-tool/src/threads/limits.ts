import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BudgetError } from "./errors.js";
import { ledger } from "./ledger.js";
import type { ThreadStore } from "./store.js";

/**
 * What keeps agents within bounds without a person watching: a budget for the
 * day, and the switch that stops them all and stays off across a restart.
 */

/** What the agents of a repository cost today, as Claude Code reported it turn by turn. */
export function spentToday(store: ThreadStore, projectId: string, now = new Date()): number {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  let spent = 0;
  for (const t of store.threads(projectId))
    for (const e of store.events(t.id)) if (e.type === "turn_end" && e.costUsd && new Date(e.at) >= day) spent += e.costUsd;
  // and the tasks of a pipeline that changed this repository
  for (const t of ledger(store)) if (t.projectId === projectId && t.costUsd && new Date(t.at) >= day) spent += t.costUsd;
  return spent;
}

/** Why no more work may start in a repository today, or null. */
export function overBudget(store: ThreadStore, projectId: string): BudgetError | null {
  const budget = store.settings(projectId).dailyBudgetUsd;
  if (!budget) return null;
  const spent = spentToday(store, projectId);
  if (spent < budget) return null;
  return new BudgetError(
    `today's budget for this repository is spent ($${spent.toFixed(2)} of $${budget.toFixed(2)}): raise it in the project's settings, or go on tomorrow`,
  );
}

const flag = (store: ThreadStore) => join(store.root, "halted");

export const isHalted = (store: ThreadStore): boolean => existsSync(flag(store));

export function setHalted(store: ThreadStore, on: boolean): void {
  if (on) writeFileSync(flag(store), `${new Date().toISOString()}\n`, { mode: 0o600 });
  else rmSync(flag(store), { force: true });
}
