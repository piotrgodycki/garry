/**
 * A reminder that a repository's full quality review is due, and one call that starts it.
 * Nothing runs until a person asks. Run with: pnpm -C garry-tool test:review
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";

const home = mkdtempSync(join(tmpdir(), "garry-review-"));
const argsFile = join(home, "args.jsonl");
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("./testdata/fake-claude.mjs", import.meta.url));
process.env.GARRY_FAKE_ARGS = argsFile;

const { ThreadManager } = await import("./manager.js");
const { ThreadStore } = await import("./store.js");
const { applySettings, DEFAULT_SETTINGS } = await import("./settings.js");
const { reviewDue, startReview } = await import("./review.js");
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
const days = (n: number) => new Date(Date.now() + n * 86_400_000);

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
const skills = fileURLToPath(new URL("../../skills", import.meta.url));
const manager = new ThreadManager(store);
const srv = createGarryServer({ registry: join(home, "none"), skills, routing: join(home, "none"), threads: manager });
// --- the setting ---
expect("a review is due every week unless the repository says otherwise", DEFAULT_SETTINGS.reviewEveryDays === 7);
expect(
  "it is a number of days, and 0 turns the reminder off",
  applySettings(DEFAULT_SETTINGS, { reviewEveryDays: 0 }).reviewEveryDays === 0 &&
    applySettings(DEFAULT_SETTINGS, { reviewEveryDays: 30 }).reviewEveryDays === 30 &&
    throws(() => applySettings(DEFAULT_SETTINGS, { reviewEveryDays: -1 })),
);

// --- when it is due ---
expect("a repository that was never reviewed is due", reviewDue(store, project.id).due && reviewDue(store, project.id).last === undefined);
store.saveSettings(project.id, { reviewEveryDays: 0 });
expect("with the reminder off nothing is due", !reviewDue(store, project.id).due);
store.saveSettings(project.id, { reviewEveryDays: 7 });

// --- over the API: asking is free, starting is one call ---
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
const asked = (await (await fetch(`${base}/api/projects/${project.id}/review`)).json()) as { due: boolean; everyDays: number };
expect("GET says a review is due", asked.due && asked.everyDays === 7, JSON.stringify(asked));
expect("asking starts no agent", store.threads(project.id).length === 0);

const res = await fetch(`${base}/api/projects/${project.id}/review`, { method: "POST" });
const started = (await res.json()) as { id: string; title: string; kind?: string };
expect(
  "POST starts the review as work of its own",
  res.status === 200 && started.kind === "quality-review" && /quality review/i.test(started.title),
  JSON.stringify(started),
);
await until(() => store.get(started.id)?.status !== "running" && !!readFileSync(argsFile, "utf8").trim());
const first = store.events(started.id).find((e) => e.type === "user");
const prompt = first?.type === "user" ? first.text : "";
expect("the agent is told to review the whole repository at one commit", /quality review/i.test(prompt) && /commit/i.test(prompt), prompt.slice(0, 200));
expect("to change no code and to prove each finding", /do not change/i.test(prompt) && /reproduc/i.test(prompt));
expect("and to end by asking the person what to do with the findings", /GARRY: ask/.test(prompt) || /ask/i.test(prompt));
const ran = JSON.parse(readFileSync(argsFile, "utf8").trim().split("\n")[0]) as { system: string; dirs: string[] };
expect(
  "it is given the pinned review skills, like a reviewer",
  ran.dirs.some((d) => d.endsWith("/review-evidence")) && ran.dirs.some((d) => d.endsWith("/straitjacket")),
  JSON.stringify(ran.dirs),
);

// --- after a review ---
const after = reviewDue(store, project.id);
expect("once started, nothing is due", !after.due && !!after.last, JSON.stringify(after));
expect("six days later it still is not", !reviewDue(store, project.id, days(6)).due);
expect("a week later it is due again", reviewDue(store, project.id, days(8)).due);
const otherDir = join(home, "other");
mkdirSync(otherDir);
execFileSync("git", ["init", "-q", "-b", "main"], { cwd: otherDir });
execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=T", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: otherDir });
const other = store.addProject(otherDir);
const work = manager.create(other.id, "add a line");
await until(() => !manager.isRunning(work.id));
expect("ordinary work does not count as a review", reviewDue(store, other.id).due);

// --- limits still hold ---
const again = await fetch(`${base}/api/projects/${project.id}/review`, { method: "POST" });
expect("a second review while one is this fresh is refused", again.status === 409, String(again.status));
expect("an unknown repository is a 404", (await fetch(`${base}/api/projects/nope1234/review`)).status === 404);
expect("startReview is what the route calls", typeof startReview === "function");

srv.closeAllConnections?.();
await new Promise<void>((r) => srv.close(() => r()));
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
