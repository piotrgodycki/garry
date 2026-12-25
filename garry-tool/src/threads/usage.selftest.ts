/**
 * Keeping agents cheap: billing from the Claude plan only, a stop on what one turn may cost, the
 * model's effort, a plan limit that is not a failure, and a view of what was used.
 * With a stand-in for Claude Code. Run with: pnpm -C garry-tool test:usage
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { ThreadEvent } from "./store.js";

const home = mkdtempSync(join(tmpdir(), "garry-usage-"));
const argsFile = join(home, "args.jsonl");
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("./testdata/fake-claude.mjs", import.meta.url));
process.env.GARRY_FAKE_ARGS = argsFile;
// a key left in the shell: Claude Code would bill the API with it, without a word
process.env.ANTHROPIC_API_KEY = "sk-left-in-the-shell";
process.env.ANTHROPIC_AUTH_TOKEN = "also-left";
process.env.CLAUDE_CODE_OAUTH_TOKEN = "the-plan";

const { ThreadManager } = await import("./manager.js");
const { ThreadStore } = await import("./store.js");
const { applySettings, DEFAULT_SETTINGS, defaultBilling } = await import("./settings.js");
const { agentEnv } = await import("./agent.js");
const { usage } = await import("./usage.js");
const { threadState } = await import("../status/status.js");
const { createGarryServer } = await import("../server/server.js");

let failed = 0;
const expect = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  if (!ok) failed++;
};
const until = async (f: () => boolean, ms = 15_000) => {
  const end = Date.now() + ms;
  while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  return f();
};
const throws = (f: () => unknown) => {
  try {
    f();
    return false;
  } catch {
    return true;
  }
};
interface Started {
  env: string[];
  budget: string | null;
  effort: string | null;
  model: string | null;
}
const started = (): Started[] =>
  readFileSync(argsFile, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Started);
const ends = (events: ThreadEvent[]) => events.filter((e) => e.type === "turn_end") as Extract<ThreadEvent, { type: "turn_end" }>[];

// --- the settings ---
expect(
  "by default the Claude plan pays and nothing else, a turn stops at 2 dollars, and the effort is the model's own",
  DEFAULT_SETTINGS.billing === "plan" && DEFAULT_SETTINGS.turnBudgetUsd === 2 && DEFAULT_SETTINGS.effort === "",
);
expect(
  "billing is any or plan",
  applySettings(DEFAULT_SETTINGS, { billing: "plan" }).billing === "plan" && throws(() => applySettings(DEFAULT_SETTINGS, { billing: "free" })),
);
expect(
  "a turn's budget is dollars, zero or more",
  applySettings(DEFAULT_SETTINGS, { turnBudgetUsd: 2.5 }).turnBudgetUsd === 2.5 && throws(() => applySettings(DEFAULT_SETTINGS, { turnBudgetUsd: -1 })),
);
expect(
  "effort is low, medium, high or left to the model",
  applySettings(DEFAULT_SETTINGS, { effort: "low" }).effort === "low" && throws(() => applySettings(DEFAULT_SETTINGS, { effort: "max" })),
);

// --- the environment ---
const plan = agentEnv(process.env, true);
expect("plan only: no API key or API token reaches Claude Code", !plan.ANTHROPIC_API_KEY && !plan.ANTHROPIC_AUTH_TOKEN);
expect("plan only: the plan's own sign-in stays", plan.CLAUDE_CODE_OAUTH_TOKEN === "the-plan");
expect("any billing: the key passes, as before", agentEnv(process.env).ANTHROPIC_API_KEY === "sk-left-in-the-shell");

const repo = join(home, "shop");
mkdirSync(repo);
const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, stdio: "pipe" });
git("init", "-q", "-b", "main");
git("config", "user.email", "t@example.com");
git("config", "user.name", "T");
writeFileSync(join(repo, "README.md"), "shop\n");
git("add", "-A");
git("commit", "-qm", "init");
const store = new ThreadStore();
const project = store.addProject(repo);
const threads = new ThreadManager(store);
threads.model = (t) => (t.role === "reviewer" ? "claude-opus-5-6" : "claude-sonnet-5-6");

// --- a repository that asked for the API: a server someone deployed, with a key of its own ---
expect(
  "the API is asked for by name, per repository or with GARRY_BILLING=any for a whole server",
  defaultBilling({ GARRY_BILLING: "any" }) === "any" && defaultBilling({}) === "plan" && defaultBilling({ GARRY_BILLING: "nonsense" }) === "plan",
);
store.saveSettings(project.id, { billing: "any", turnBudgetUsd: 0 });
const a = threads.create(project.id, "add a line");
await until(() => !threads.isRunning(a.id));
expect(
  "then the key reaches the agent, and with no stop set no cost flags are passed",
  started()[0].env.includes("ANTHROPIC_API_KEY") && started()[0].budget === null && started()[0].effort === null,
);
expect("the turn records that the API was billed", ends(store.events(a.id))[0]?.billed === "api", JSON.stringify(ends(store.events(a.id))[0]));
expect("and which model ran it", ends(store.events(a.id))[0]?.model === "claude-sonnet-5-6");

// --- a turn on the plan, with a stop and an effort ---
store.saveSettings(project.id, { billing: "plan", turnBudgetUsd: 2, effort: "medium" });
const b = threads.create(project.id, "add another line");
await until(() => !threads.isRunning(b.id));
const sb = started()[1];
expect(
  "plan only: the key does not reach the agent",
  !sb.env.includes("ANTHROPIC_API_KEY") && !sb.env.includes("ANTHROPIC_AUTH_TOKEN") && sb.env.includes("CLAUDE_CODE_OAUTH_TOKEN"),
  sb.env.join(","),
);
expect("the turn's budget and the effort are passed to Claude Code", sb.budget === "2" && sb.effort === "medium", `${sb.budget} ${sb.effort}`);
expect("the turn records that the plan was used", ends(store.events(b.id))[0]?.billed === "plan");

// --- the plan's limit is not a failure of the work ---
const c = threads.create(project.id, "LIMIT add a third line");
await until(() => !threads.isRunning(c.id));
const end = ends(store.events(c.id))[0];
expect("a turn stopped by the plan's limit says so", end?.ok === false && end.limit === true, JSON.stringify(end));
const state = threadState(store.get(c.id)!, store.events(c.id), false);
expect(
  "the work waits for the limit, with the agent's own words about the reset",
  state?.state === "needs-you" && /limit/i.test(state.detail) && /3:00pm/.test(state.detail),
  state?.detail,
);

// --- what was used ---
const reviewer = threads.join(b.id, "[review] look", "Review", "reviewer");
await until(() => !threads.isRunning(reviewer.id));
const u = usage(store, { days: 1 });
expect("usage counts every turn that ran", u.total.turns === 4, String(u.total.turns));
expect("and adds up what Claude Code reported", Math.abs(u.total.costUsd - 0.03) < 1e-9, String(u.total.costUsd));
const by = (k: string) => u.byModel.find((m) => m.key === k);
expect("by model", by("claude-sonnet-5-6")?.turns === 3 && by("claude-opus-5-6")?.turns === 1, JSON.stringify(u.byModel));
expect(
  "by who was billed",
  u.byBilling.find((x) => x.key === "plan")?.turns === 3 && u.byBilling.find((x) => x.key === "api")?.turns === 1,
  JSON.stringify(u.byBilling),
);
expect("by role", u.byRole.find((x) => x.key === "reviewer")?.turns === 1 && u.byRole.find((x) => x.key === "writer")?.turns === 3, JSON.stringify(u.byRole));
expect("by repository", u.byProject.length === 1 && u.byProject[0].key === project.name && u.byProject[0].turns === 4, JSON.stringify(u.byProject));
expect("turns the plan's limit stopped are counted", u.limitHits === 1);
expect("today is a day of its own", u.byDay.length === 1 && u.byDay[0].turns === 4);

// --- red checks and what they cost ---
store.saveSettings(project.id, { gate: "false", gateRetries: 1 });
const d = threads.create(project.id, "add a fourth line");
await until(() => !threads.isRunning(d.id), 30_000);
expect("turns spent on fixing red checks are counted apart", usage(store, { days: 1 }).fixTurns === 1, String(usage(store, { days: 1 }).fixTurns));

// --- over the API ---
const srv = createGarryServer({ registry: join(home, "none"), skills: join(home, "none"), routing: join(home, "none"), threads });
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
const res = await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/usage?days=7`);
const body = (await res.json()) as { total: { turns: number }; days: number };
expect("GET /api/usage gives the same view", res.status === 200 && body.total.turns === 6 && body.days === 7, JSON.stringify(body).slice(0, 200));
srv.closeAllConnections?.();
await new Promise<void>((r) => srv.close(() => r()));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
