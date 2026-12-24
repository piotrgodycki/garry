/**
 * How far a project lets Garry go by itself once the checks are green and the reviewer approved:
 * nothing (1), a commit (2), a commit and a draft pull request (3). Never a merge. With a stand-in
 * for Claude Code and for GitHub. Run with: pnpm -C garry-tool test:autonomy
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ThreadEvent } from "../threads/store.js";

const home = mkdtempSync(join(tmpdir(), "garry-autonomy-"));
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("../threads/testdata/fake-claude.mjs", import.meta.url));

const { ThreadManager } = await import("../threads/manager.js");
const { ThreadStore } = await import("../threads/store.js");
const { Publisher } = await import("../threads/publish.js");
const { applySettings, DEFAULT_SETTINGS } = await import("../threads/settings.js");
const { Teams } = await import("./teams.js");

let failed = 0;
const expect = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  if (!ok) failed++;
};
const until = async (f: () => boolean, ms = 20_000) => {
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
const git = (cwd: string, a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: "pipe" });

// --- the setting ---
expect("a project starts at level 1: Garry does nothing by itself", DEFAULT_SETTINGS.autonomy === 1);
expect("level 2 needs nothing else", applySettings(DEFAULT_SETTINGS, { autonomy: 2 }).autonomy === 2);
expect("only 1, 2 or 3", throws(() => applySettings(DEFAULT_SETTINGS, { autonomy: 4 })) && throws(() => applySettings(DEFAULT_SETTINGS, { autonomy: 0 })));
expect(
  "level 3 pushes by itself, so the project must allow pushes first",
  throws(() => applySettings(DEFAULT_SETTINGS, { autonomy: 3 })) && applySettings(DEFAULT_SETTINGS, { autonomy: 3, push: "allow" }).autonomy === 3,
);
expect(
  "a project at level 3 cannot go back to asking before a push without lowering the level",
  throws(() => applySettings({ ...DEFAULT_SETTINGS, autonomy: 3, push: "allow" }, { push: "ask" })),
);

// --- a project whose origin is github.com/octo/shop, served from a local repository ---
const remotes = join(home, "remotes");
const bare = join(remotes, "octo", "shop.git");
execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
const repo = join(home, "shop");
execFileSync("git", ["init", "-q", "-b", "main", repo]);
writeFileSync(join(repo, "README.md"), "# shop\n");
git(repo, ["config", "user.name", "t"]);
git(repo, ["config", "user.email", "t@t"]);
git(repo, ["add", "-A"]);
git(repo, ["commit", "-qm", "init"]);
git(repo, ["remote", "add", "origin", "https://github.com/octo/shop.git"]);
git(repo, ["config", `url.file://${remotes}/.insteadOf`, "https://github.com/"]);
git(repo, ["push", "-q", "origin", "main"]);

const prs: { head: string; draft: boolean | undefined; title: string }[] = [];
const merges: string[] = [];
let refuse = false;
const host = {
  defaultBranch: async () => "main",
  openPr: async (_o: string, _n: string, head: string, _b: string, title: string, _body: string, draft?: boolean) => {
    if (refuse) throw new Error("GitHub said no");
    prs.push({ head, draft, title });
    return { number: prs.length, url: `https://github.com/octo/shop/pull/${prs.length}` };
  },
  setLabel: async () => undefined,
  merge: async (head: string) => void merges.push(head),
};
const store = new ThreadStore();
const threads = new ThreadManager(store, { publisher: (s, e) => new Publisher(s, e, { token: () => "token", host: () => host }) });
const teams = new Teams(threads);
const project = store.addProject(repo);
const set = (s: Record<string, unknown>) => store.saveSettings(project.id, s);
const remoteHas = (branch: string) => git(bare, ["branch", "--list", branch]).trim() !== "";
const autos = (id: string) => store.events(id).filter((e) => e.type === "auto") as Extract<ThreadEvent, { type: "auto" }>[];
const approved = async (task: string) => {
  const pair = teams.startPair(project.id, task);
  await until(() => pair.status === "approved" || pair.status === "needs-you");
  // what Garry does by itself follows the approval
  await new Promise((r) => setTimeout(r, 600));
  return { pair, writer: store.get(pair.writer)! };
};

// --- level 1 ---
set({ gate: "true" });
const one = await approved("add a line");
expect("the pair was approved", one.pair.status === "approved", one.pair.status);
expect("level 1: approved work waits for you to commit it", !one.writer.commit && autos(one.writer.id).length === 0);

// --- level 2 ---
set({ autonomy: 2 });
const two = await approved("add another line");
const twoAutos = autos(two.writer.id);
expect("level 2: approved work with green checks is committed", !!two.writer.commit && git(two.writer.worktree, ["status", "--porcelain"]).trim() === "");
expect(
  "the commit is recorded as Garry's own, with the reason",
  twoAutos.length === 1 && twoAutos[0].step === "commit" && twoAutos[0].done && /green/.test(twoAutos[0].reason) && /approved/.test(twoAutos[0].reason),
  JSON.stringify(twoAutos),
);
expect("the commit message is the task", git(two.writer.worktree, ["log", "-1", "--format=%s"]).trim() === "add another line");
expect("level 2 pushes nothing", !remoteHas(two.writer.branch) && prs.length === 0);

// --- level 2 without checks: nothing proves the work ---
set({ gate: "" });
const bareWork = await approved("add a third line");
const skipped = autos(bareWork.writer.id);
expect(
  "without checks nothing is committed, and the log says why",
  !bareWork.writer.commit && skipped.length === 1 && !skipped[0].done && /checks/.test(skipped[0].reason),
  JSON.stringify(skipped),
);

// --- red checks never reach an approval, so never a commit ---
set({ gate: "false", gateRetries: 0 });
const red = teams.startPair(project.id, "add a fourth line");
await until(() => red.status === "needs-you");
expect(
  "red checks: the pair waits for you and nothing is committed",
  red.status === "needs-you" && !store.get(red.writer)!.commit && autos(red.writer).length === 0,
);

// --- level 3 ---
set({ gate: "true", push: "allow", autonomy: 3 });
const three = await approved("add a fifth line");
await until(() => !!store.get(three.pair.writer)!.pr);
const t3 = store.get(three.pair.writer)!;
const a3 = autos(t3.id);
expect("level 3: the work is committed and pushed", !!t3.commit && remoteHas(t3.branch));
expect(
  "level 3: a pull request is opened as a draft, whatever the project's own draft setting",
  prs.length === 1 && prs[0].draft === true && prs[0].head === t3.branch,
  JSON.stringify(prs),
);
expect(
  "both steps are recorded with their reasons",
  a3.length === 2 && a3[0].step === "commit" && a3[1].step === "pr" && a3.every((a) => a.done && a.reason.length > 10),
  JSON.stringify(a3),
);
expect("nothing is ever merged", merges.length === 0 && git(bare, ["rev-parse", "main"]).trim() === git(repo, ["rev-parse", "main"]).trim());

// --- level 3 when GitHub refuses the pull request: the commit stays and the work waits ---
refuse = true;
const guarded = await approved("add a sixth line");
await until(() => autos(guarded.pair.writer).length === 2);
const g = store.get(guarded.pair.writer)!;
const ag = autos(g.id);
expect(
  "a pull request that could not be opened is recorded and the work waits for you, committed",
  !!g.commit && !g.pr && ag.length === 2 && ag[1].step === "pr" && !ag[1].done && /GitHub said no/.test(ag[1].reason),
  JSON.stringify(ag),
);
refuse = false;

// --- all agents stopped: Garry does nothing by itself either ---
set({ autonomy: 2 });
const halted = teams.startPair(project.id, "SLOW add a seventh line");
await until(() => threads.isRunning(halted.writer));
threads.haltAll();
await new Promise((r) => setTimeout(r, 500));
expect("stopped agents commit nothing", !store.get(halted.writer)!.commit && autos(halted.writer).every((a) => !a.done));
threads.resume();

teams.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
