import { ledger } from "./ledger.js";
import type { ThreadStore } from "./store.js";

/**
 * What the agents used: turns and what Claude Code estimated they cost, by day,
 * repository, model, role and who paid. On a Claude plan the dollars are an
 * estimate of how much of the plan's limit went, not a bill.
 */
export interface UsageRow {
  key: string;
  turns: number;
  costUsd: number;
}

export interface Usage {
  days: number;
  total: { turns: number; costUsd: number };
  byDay: UsageRow[];
  byProject: UsageRow[];
  byModel: UsageRow[];
  byRole: UsageRow[];
  byBilling: UsageRow[];
  /** turns Garry started itself to fix red checks */
  fixTurns: number;
  /** turns the plan's usage limit stopped */
  limitHits: number;
}

const day = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function usage(store: ThreadStore, opts: { days?: number; projectId?: string; now?: Date } = {}): Usage {
  const days = Math.min(Math.max(Math.trunc(opts.days ?? 7) || 7, 1), 90);
  const from = new Date(opts.now ?? new Date());
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - (days - 1));
  const maps = { byDay: new Map(), byProject: new Map(), byModel: new Map(), byRole: new Map(), byBilling: new Map() } as Record<string, Map<string, UsageRow>>;
  const add = (map: string, key: string, cost: number) => {
    const row = maps[map].get(key) ?? { key, turns: 0, costUsd: 0 };
    row.turns++;
    row.costUsd += cost;
    maps[map].set(key, row);
  };
  const count = (t: { at: string; costUsd?: number; project: string; model?: string; role: string; billed?: string; fix?: boolean; limit?: boolean }) => {
    const cost = t.costUsd ?? 0;
    out.total.turns++;
    out.total.costUsd += cost;
    add("byDay", day(t.at), cost);
    add("byProject", t.project, cost);
    add("byModel", t.model ?? "Claude Code's default", cost);
    add("byRole", t.role, cost);
    add("byBilling", t.billed ?? "unknown", cost);
    if (t.fix) out.fixTurns++;
    if (t.limit) out.limitHits++;
  };
  const out: Usage = { days, total: { turns: 0, costUsd: 0 }, byDay: [], byProject: [], byModel: [], byRole: [], byBilling: [], fixTurns: 0, limitHits: 0 };
  for (const p of store.projects()) {
    if (opts.projectId && p.id !== opts.projectId) continue;
    for (const t of store.threads(p.id)) {
      let auto = false;
      for (const e of store.events(t.id)) {
        if (e.type === "user") auto = e.auto === "gate";
        if (e.type !== "turn_end" || new Date(e.at) < from) continue;
        count({ ...e, project: p.name, role: t.role === "reviewer" ? "reviewer" : "writer", fix: auto });
      }
    }
  }
  // the tasks of a pipeline
  for (const t of ledger(store)) {
    if ((opts.projectId && t.projectId !== opts.projectId) || new Date(t.at) < from) continue;
    count({ ...t, role: `pipeline: ${t.stage}` });
  }
  const rows = (m: string, byKey = false) =>
    [...maps[m].values()].sort((a, b) => (byKey ? b.key.localeCompare(a.key) : b.costUsd - a.costUsd || b.turns - a.turns));
  return { ...out, byDay: rows("byDay", true), byProject: rows("byProject"), byModel: rows("byModel"), byRole: rows("byRole"), byBilling: rows("byBilling") };
}
