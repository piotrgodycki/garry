import { ThreadStore } from "../threads/store.js";
import { usage, type UsageRow } from "../threads/usage.js";

const HELP = `garry usage [--days 7] [--json]

What the agents used: turns and the cost Claude Code estimated for them, by day,
repository, model, role and who paid. On a Claude plan the dollars are an estimate
of how much of the plan's limit went, not a bill.`;

const table = (title: string, rows: UsageRow[]) =>
  [`\n${title}`, ...rows.map((r) => `  ${r.key.padEnd(32)} ${String(r.turns).padStart(5)} turns  $${r.costUsd.toFixed(2)}`)].join("\n");

export function runUsage(args: string[]): void {
  if (args.includes("--help") || args.includes("-h")) return console.log(HELP);
  const at = args.indexOf("--days");
  const u = usage(new ThreadStore(), { days: at >= 0 ? Number(args[at + 1]) : 7 });
  if (args.includes("--json")) return console.log(JSON.stringify(u, null, 2));
  const share = u.total.turns ? Math.round((u.fixTurns / u.total.turns) * 100) : 0;
  console.log(`Last ${u.days} days: ${u.total.turns} turns, $${u.total.costUsd.toFixed(2)} as Claude Code estimates it`);
  console.log(`Turns spent on fixing red checks: ${u.fixTurns} (${share}%). Turns the plan's limit stopped: ${u.limitHits}`);
  const parts: [string, UsageRow[]][] = [
    ["By day", u.byDay],
    ["By repository", u.byProject],
    ["By model", u.byModel],
    ["By role", u.byRole],
    ["Who paid", u.byBilling],
  ];
  for (const [title, rows] of parts) if (rows.length) console.log(table(title, rows));
}
