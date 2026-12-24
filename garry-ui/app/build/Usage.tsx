import { useEffect, useState } from "react";
import type { Usage, UsageRow } from "garry-client";
import { client } from "../lib/client";
import styles from "./build.module.css";

const money = (n: number) => `$${n.toFixed(2)}`;
const line = (rows: UsageRow[]) => rows.map((r) => `${r.key}: ${r.turns} (${money(r.costUsd)})`).join(" · ");
const WHO: Record<string, string> = { plan: "the plan", api: "the API", unknown: "not recorded" };

/** What the agents of one repository used in the last week, next to the settings that limit it. */
export default function UsagePanel({ projectId }: { projectId: string }) {
  const [u, setU] = useState<Usage | null>(null);
  useEffect(() => {
    let alive = true;
    client.usage(7, projectId).then(
      (x) => alive && setU(x),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [projectId]);
  if (!u) return null;
  if (!u.total.turns)
    return (
      <div className={styles.field} aria-label="what the agents used">
        <span className="fieldLabel">Used in the last 7 days</span>
        <span className={styles.meta}>No agent has run here yet.</span>
      </div>
    );
  const today = u.byDay[0];
  return (
    <div className={styles.field} aria-label="what the agents used">
      <span className="fieldLabel">Used in the last 7 days</span>
      <span>
        {u.total.turns} turns, {money(u.total.costUsd)} as Claude Code estimates it
        {today ? `. Latest day, ${today.key}: ${today.turns} turns, ${money(today.costUsd)}` : ""}
      </span>
      <span className={styles.meta}>By model: {line(u.byModel)}</span>
      <span className={styles.meta}>By role: {line(u.byRole)}</span>
      <span className={styles.meta}>Who paid: {line(u.byBilling.map((r) => ({ ...r, key: WHO[r.key] ?? r.key })))}</span>
      <span className={styles.meta}>
        Turns spent on fixing red checks: {u.fixTurns}. Turns the plan's limit stopped: {u.limitHits}.
      </span>
    </div>
  );
}
