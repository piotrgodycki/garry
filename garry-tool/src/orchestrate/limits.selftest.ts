/**
 * A pipeline's agents work under the limits of the repository they change: who pays, what a
 * turn and a day may cost, how long a turn may take, and the repository's checks.
 * With a stand-in for Claude Code. Run with: pnpm -C garry-tool test:run-limits
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Task } from "./delegate.js";

const home = mkdtempSync(join(tmpdir(), "garry-run-limits-"));
const argsFile = join(home, "args.jsonl");
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("../threads/testdata/fake-claude.mjs", import.meta.url));
process.env.GARRY_FAKE_ARGS = argsFile;
process.env.ANTHROPIC_API_KEY = "sk-left-in-the-shell";

const { LiveDelegate } = await import("./live.js");
const { ThreadStore } = await import("../threads/store.js");
const { usage } = await import("../threads/usage.js");
const { spentToday } = await import("../threads/limits.js");

let failed = 0;
const expect = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  if (!ok) failed++;
};
const why = async (f: () => Promise<unknown>): Promise<string> => {
  try {
    await f();
    return "";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};
interface Started {
  env: string[];
  budget: string | null;
  effort: string | null;
  cwd: string;
}
const started = (): Started[] =>
  readFileSync(argsFile, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Started);

const repo = (name: string) => {
  const dir = join(home, name);
  mkdirSync(dir);
  const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "T");
  writeFileSync(join(dir, "README.md"), `${name}\n`);
  git("add", "-A");
  git("commit", "-qm", "init");
  return { dir, git };
};

// a repository Garry knows from Build, and the feature's worktree of it
const shop = repo("shop");
const worktree = join(home, "ws", "shop");
mkdirSync(join(home, "ws"));
shop.git("worktree", "add", "-q", "-b", "feature/f1", worktree);
// a repository Build has never seen
const other = repo("other");
const registry = repo("registry");

const store = new ThreadStore();
const project = store.addProject(shop.dir);
const task = (stage: string, repoDir: string | null = worktree, service = "shop"): Task =>
  repoDir
    ? { stage, scope: "service", service, repo: repoDir, agent: "claude", model: "claude-sonnet-5-5", skills: [] }
    : { stage, scope: "global", agent: "claude", model: "claude-opus-5-5", skills: [] };
const delegate = (title = "a cart", minuteMs?: number) =>
  new LiveDelegate({ feature: { id: "f1", title }, globalCwd: registry.dir, log: () => {}, store, minuteMs });

// --- who pays, and what a turn may cost ---
store.saveSettings(project.id, { billing: "plan", turnBudgetUsd: 2, effort: "low" });
const first = await delegate().run(task("implement"));
const s = started()[0];
expect("the task ran in the feature's worktree", first.outcome === "done" && s.cwd.endsWith("/ws/shop"), s.cwd);
expect("plan only: the repository's setting keeps the API key from a pipeline's agent", !s.env.includes("ANTHROPIC_API_KEY"), s.env.join(","));
expect("the turn's budget and the effort are the repository's", s.budget === "2" && s.effort === "low", `${s.budget} ${s.effort}`);

// --- what was used ---
let u = usage(store, { days: 1 });
expect("a pipeline's turn is counted in the repository's usage", u.total.turns === 1 && u.byProject[0]?.key === project.name, JSON.stringify(u.byProject));
expect(
  "with its model, its stage as the role, and who paid",
  u.byModel[0]?.key === "claude-sonnet-5-5" && u.byRole[0]?.key === "pipeline: implement" && u.byBilling[0]?.key === "plan",
);
expect("and in what the repository spent today", Math.abs(spentToday(store, project.id) - 0.01) < 1e-9, String(spentToday(store, project.id)));

// --- the repository's checks ---
store.saveSettings(project.id, { gate: "true" });
expect("green checks: the task is done", (await delegate().run(task("implement"))).outcome === "done");
const before = started().length;
store.saveSettings(project.id, { gate: "echo 2 tests failed; false", gateRetries: 1 });
const red = await delegate().run(task("implement"));
expect("red checks go back to the agent as often as the repository says", started().length - before === 2, String(started().length - before));
expect(
  "still red: the task waits for a person, with what the checks printed",
  red.outcome === "ask" && /checks are red/i.test(red.said) && /2 tests failed/.test(red.said),
  red.said,
);
expect("the turn spent on fixing is counted apart", usage(store, { days: 1 }).fixTurns === 1);
const beforeReview = started().length;
expect(
  "a review changes nothing, so no checks run after it",
  (await delegate().run(task("review"))).outcome === "done" && started().length - beforeReview === 1,
);
store.saveSettings(project.id, { gate: "" });

// --- the plan's limit ---
const limited = await delegate("LIMIT a cart").run(task("implement"));
expect(
  "a turn the plan's limit stops waits for a person, it does not fail the run",
  limited.outcome === "ask" && /limit/i.test(limited.said) && /3:00pm/.test(limited.said),
  limited.said,
);

// --- how long a turn may take ---
store.saveSettings(project.id, { turnMinutes: 1 });
const slow = await why(() => delegate("SLOW a cart", 300).run(task("implement")));
expect("a turn that takes longer than the repository allows is stopped", /longer than 1 minute/.test(slow), slow);
store.saveSettings(project.id, { turnMinutes: 30 });

// --- the day's budget ---
store.saveSettings(project.id, { dailyBudgetUsd: 0.02 });
const count = started().length;
const broke = await why(() => delegate().run(task("implement")));
expect("once the repository's budget for the day is spent, no task starts there", /budget/.test(broke) && started().length === count, broke);
store.saveSettings(project.id, { dailyBudgetUsd: 0 });

// --- outside Build ---
const outside = await delegate().run(task("implement", other.dir, "other"));
const so = started().at(-1)!;
expect(
  "a repository Build does not know runs under Garry's defaults: the plan only, and a stop on the turn",
  outside.outcome === "done" && !so.env.includes("ANTHROPIC_API_KEY") && so.budget === "2",
  JSON.stringify(so),
);
await delegate().run(task("spec", null));
u = usage(store, { days: 1 });
expect(
  "its turns, and those in the registry, are still counted",
  u.byProject.some((p) => p.key === "other") && u.byProject.some((p) => p.key === "registry"),
  JSON.stringify(u.byProject),
);
expect("and nothing was billed to the API", !u.byBilling.some((b) => b.key === "api"), JSON.stringify(u.byBilling));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
