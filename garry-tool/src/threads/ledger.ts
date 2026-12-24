import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Project, ThreadStore } from "./store.js";

/**
 * Turns that ran outside a Build thread: the tasks of a pipeline. Kept in one
 * file so that the day's budget and the view of what was used count them too.
 */
export interface LedgerTurn {
  /** the Build repository the turn changed, when Garry knows it */
  projectId?: string;
  /** that repository's name, or the folder's */
  project: string;
  stage: string;
  model?: string;
  costUsd?: number;
  billed?: "plan" | "api";
  limit?: boolean;
  /** Garry started it to fix red checks */
  fix?: boolean;
  at: string;
}

const file = (store: ThreadStore) => join(store.root, "pipeline-turns.jsonl");

export function recordTurn(store: ThreadStore, turn: LedgerTurn): void {
  appendFileSync(file(store), `${JSON.stringify(turn)}\n`, { mode: 0o600 });
}

export function ledger(store: ThreadStore): LedgerTurn[] {
  if (!existsSync(file(store))) return [];
  const out: LedgerTurn[] = [];
  for (const l of readFileSync(file(store), "utf8").split("\n")) {
    if (!l.trim()) continue;
    try {
      out.push(JSON.parse(l) as LedgerTurn);
    } catch {
      // a line cut off by a crash is not worth losing the rest for
    }
  }
  return out;
}

const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

/** The Build repository a folder belongs to: the repository itself, or a worktree of it. */
export function projectFor(store: ThreadStore, cwd: string): Project | null {
  let root: string;
  try {
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
    root = real(dirname(common));
  } catch {
    return null;
  }
  return store.projects().find((p) => real(p.path) === root) ?? null;
}
