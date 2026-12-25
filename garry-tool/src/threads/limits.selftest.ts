/**
 * Limits on agents (how long a turn may take, how many work at once, what a day may cost) and the
 * switch that stops them all, with a stand-in for Claude Code. Run with: pnpm -C garry-tool test:limits
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";

const home = mkdtempSync(join(tmpdir(), "garry-limits-"));
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("./testdata/fake-claude.mjs", import.meta.url));

const { BudgetError, HaltedError, ThreadManager } = await import("./manager.js");
const { ThreadStore } = await import("./store.js");
const { applySettings, DEFAULT_SETTINGS } = await import("./settings.js");
const { threadState } = await import("../status/status.js");
const { GarryQueue } = await import("../garry/queue.js");
const { Teams } = await import("../garry/teams.js");
const { createGarryServer } = await import("../server/server.js");
const { DeviceStore } = await import("../server/auth.js");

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
const thrown = (f: () => unknown): unknown => {
  try {
    f();
  } catch (e) {
    return e;
  }
  return null;
};

const repo = join(home, "shop");
execFileSync("git", ["init", "-q", repo]);
writeFileSync(join(repo, "README.md"), "# shop\n");
execFileSync("git", ["-C", repo, "add", "-A"]);
execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"]);

// a "minute" of 200 ms, so a one minute limit can be watched
const threads = new ThreadManager(new ThreadStore(process.env.GARRY_HOME!), { minuteMs: 200 });
const shop = threads.store.addProject(repo, "Shop");
const set = (s: Record<string, unknown>) => threads.store.saveSettings(shop.id, s);
const events = (id: string) => threads.store.events(id);
const state = (id: string) => threadState(threads.store.get(id)!, events(id), threads.isRunning(id), threads.isWaiting(id));
const idle = (id: string) => until(() => !threads.isRunning(id));

// settings
expect(
  "defaults: 20 minutes a turn, 2 agents at once, 15 dollars a day",
  DEFAULT_SETTINGS.turnMinutes === 20 && DEFAULT_SETTINGS.maxAgents === 2 && DEFAULT_SETTINGS.dailyBudgetUsd === 15,
);
const refuses = (input: unknown) => thrown(() => applySettings(DEFAULT_SETTINGS, input)) !== null;
expect("a turn may take up to 240 minutes; 0 is no limit", refuses({ turnMinutes: 241 }) && refuses({ turnMinutes: -1 }) && !refuses({ turnMinutes: 0 }));
expect("up to 20 agents at once; 0 is no limit", refuses({ maxAgents: 21 }) && refuses({ maxAgents: 1.5 }) && !refuses({ maxAgents: 0 }));
expect("a budget is a number of dollars, 0 for none", refuses({ dailyBudgetUsd: -1 }) && refuses({ dailyBudgetUsd: "x" }) && !refuses({ dailyBudgetUsd: 2.5 }));

// a turn that takes too long
set({ turnMinutes: 1, maxAgents: 0 });
const slow = threads.create(shop.id, "SLOW task");
expect("a turn over its time is stopped", await idle(slow.id), "still running");
expect(
  "and says why",
  events(slow.id).some((e) => e.type === "error" && e.message.includes("longer than 1 minute")),
);
const why = state(slow.id);
expect("it needs you, with the reason in one line", why?.state === "needs-you" && why.detail.includes("longer than 1 minute"), JSON.stringify(why));

// only so many at once
set({ turnMinutes: 0, maxAgents: 1 });
const first = threads.create(shop.id, "BUSY first");
const second = threads.create(shop.id, "second waits");
expect(
  "the second waits while the first works",
  threads.isWaiting(second.id) && threads.isRunning(second.id) && !events(second.id).some((e) => e.type === "tool"),
);
expect("waiting shows as waiting", state(second.id)?.detail === "Waiting for a free agent");
const third = threads.create(shop.id, "third waits too");
expect(
  "waiting work can be stopped before it starts",
  threads.stop(third.id) && !threads.isRunning(third.id) && threads.store.get(third.id)?.status === "error",
);
threads.stop(first.id);
expect("when the first ends, the second starts by itself", await until(() => events(second.id).some((e) => e.type === "turn_end" && e.ok)));
await idle(second.id);

// what a day may cost: the stand-in reports $0.01 a turn
set({ maxAgents: 0, dailyBudgetUsd: 0.01 });
const spent = thrown(() => threads.create(shop.id, "over budget"));
expect("work over the day's budget is refused", spent instanceof BudgetError && spent.status === 402, String(spent));
const over = thrown(() => threads.send(second.id, "one more"));
expect(
  "a follow-up too, and the thread says so",
  over instanceof BudgetError && events(second.id).some((e) => e.type === "error" && e.message.includes("budget")),
);
set({ dailyBudgetUsd: 0 });

// stop everything
const queue = new GarryQueue(threads);
const teams = new Teams(threads);
set({ maxAgents: 0 });
const a = threads.create(shop.id, "BUSY a");
const b = threads.create(shop.id, "BUSY b");
const item = queue.add("BUSY from the queue", shop.id);
const later = queue.add("later", shop.id);
await until(() => queue.get(item.id)?.status === "running");
const stopped = threads.haltAll();
expect("stop all stops every agent", stopped >= 3 && (await until(() => !threads.isRunning(a.id) && !threads.isRunning(b.id))));
await until(() => queue.get(item.id)?.status === "failed");
await new Promise((r) => setTimeout(r, 300));
expect("what waited in Garry's line stays in line", queue.get(later.id)?.status === "queued", queue.get(later.id)?.status);
expect(
  "nothing starts while Garry is stopped",
  thrown(() => threads.send(a.id, "go on")) instanceof HaltedError && thrown(() => threads.create(shop.id, "new")) instanceof HaltedError,
);
expect("a restart keeps Garry stopped", new ThreadManager(new ThreadStore(process.env.GARRY_HOME!)).halted);
threads.resume();
queue.kick();
expect("after resume the line moves again", await until(() => queue.get(later.id)?.status === "done"), queue.get(later.id)?.status);

// a pair cut off by a restart waits for a person
const pair = teams.startPair(shop.id, "BUSY pair");
await until(() => threads.isRunning(pair.writer));
teams.close();
threads.stop(pair.writer);
await idle(pair.writer);
const again = new Teams(new ThreadManager(new ThreadStore(process.env.GARRY_HOME!)));
expect("a pair nobody works on any more needs you", again.pairs().find((p) => p.id === pair.id)?.status === "needs-you");
again.close();

// over HTTP
const devices = new DeviceStore(join(home, "devices.json"));
const server = createGarryServer({ registry: join(home, "none"), skills: join(home, "none"), routing: join(home, "none"), threads, queue }, devices);
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const call = async (method: string, path: string) => {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const c = threads.create(shop.id, "BUSY c");
const st = await call("POST", "/api/agents/stop");
expect(
  "POST /api/agents/stop stops them and says how many",
  st.status === 200 && st.body.halted === true && Number(st.body.stopped) >= 1,
  JSON.stringify(st.body),
);
expect("GET /api/status says Garry is stopped", (await call("GET", "/api/status")).body.halted === true);
const blocked = await fetch(`${base}/api/threads/${c.id}/messages`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ text: "go" }),
});
expect("a message to a stopped Garry answers 423", blocked.status === 423);
const rs = await call("POST", "/api/agents/resume");
expect("POST /api/agents/resume lets them work again", rs.status === 200 && rs.body.halted === false && !threads.halted);
server.close();
queue.close();

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
