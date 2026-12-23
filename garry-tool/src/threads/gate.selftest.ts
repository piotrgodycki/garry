/**
 * The checks Garry runs after an agent's turn (a project's gate), with a stand-in for Claude Code
 * that appends each prompt to NOTES.md. Run with: pnpm -C garry-tool test:gate
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { GateError, ThreadManager } from "./manager.js";
import { redGate } from "./gate.js";
import { applySettings, DEFAULT_SETTINGS } from "./settings.js";
import { ThreadStore, type ThreadEvent } from "./store.js";
import { threadState } from "../status/status.js";
import { outcome } from "../garry/teams.js";
import { laneOf } from "../status/live.js";

process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("./testdata/fake-claude.mjs", import.meta.url));
process.env.GARRY_GITHUB_TOKEN = "ghp_" + "a".repeat(36);
const home = mkdtempSync(join(tmpdir(), "garry-gate-"));
const repo = join(home, "repo");
execFileSync("git", ["init", "-q", repo]);
writeFileSync(join(repo, "README.md"), "# demo\n");
execFileSync("git", ["add", "-A"], { cwd: repo });
execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"], { cwd: repo });

let failed = 0;
const expect = (name: string, ok: boolean) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
  if (!ok) failed++;
};
const until = async (cond: () => boolean, ms = 15000) => {
  for (let t = 0; t < ms && !cond(); t += 50) await new Promise((r) => setTimeout(r, 50));
  return cond();
};

const threads = new ThreadManager(new ThreadStore(join(home, ".garry")));
const project = threads.store.addProject(repo);
const gates = (id: string) => threads.store.events(id).filter((e): e is Extract<ThreadEvent, { type: "gate" }> => e.type === "gate");
const settle = (id: string) => until(() => !threads.isRunning(id) && threads.store.get(id)?.status !== "running");
const setGate = (gate: string, gateRetries = 2) => threads.store.saveSettings(project.id, { gate, gateRetries });

// settings
expect("no checks by default", DEFAULT_SETTINGS.gate === "" && DEFAULT_SETTINGS.gateRetries === 2);
const refuses = (input: unknown) => {
  try {
    applySettings(DEFAULT_SETTINGS, input);
    return false;
  } catch {
    return true;
  }
};
expect("the command is one line, up to 500 characters", refuses({ gate: "a\nb" }) && refuses({ gate: "x".repeat(501) }) && !refuses({ gate: " pnpm test " }));
expect(
  "a red result goes back 0 to 5 times",
  refuses({ gateRetries: 6 }) && refuses({ gateRetries: -1 }) && refuses({ gateRetries: 1.5 }) && !refuses({ gateRetries: 0 }),
);

// without checks nothing changes
const plain = threads.create(project.id, "Plain work");
await settle(plain.id);
expect("a project without checks runs none", gates(plain.id).length === 0 && threads.store.get(plain.id)?.status === "idle");

// green
setGate('test -n "$GARRY_BASE" && test -z "$GARRY_GITHUB_TOKEN" && test -f NOTES.md && echo fine');
const green = threads.create(project.id, "Green work");
await settle(green.id);
expect("the checks run after the turn, in the worktree", gates(green.id).length === 1 && gates(green.id)[0].ok && gates(green.id)[0].output.includes("fine"));
expect("the checks know the base and never see Garry's GitHub token", gates(green.id)[0].ok);
expect("green work is ready for review", threadState(threads.store.get(green.id)!, threads.store.events(green.id), false)?.state === "done");

// red, then the agent fixes it (the stand-in writes the prompt, and so the output of the checks, into NOTES.md)
setGate('grep -q "marker-7" NOTES.md || { echo "missing marker-7"; exit 1; }');
const fixed = threads.create(project.id, "Fixable work");
const seen: ThreadEvent[] = [];
threads.subscribe(fixed.id, (e) => seen.push(e));
expect("a thread counts as working while its checks run", await until(() => gates(fixed.id).length === 1 || threads.isRunning(fixed.id)));
await settle(fixed.id);
const fe = threads.store.events(fixed.id);
expect("red, then green", gates(fixed.id).length === 2 && !gates(fixed.id)[0].ok && gates(fixed.id)[1].ok);
const back = fe.find((e) => e.type === "user" && e.auto === "gate");
expect("the output of the red checks went back to the agent", Boolean(back) && back!.type === "user" && back!.text.includes("missing marker-7"));
expect(
  "the fix continued the same session",
  fe.some((e) => e.type === "text" && e.text === "resumed fake-session-1"),
);
const firstEnd = seen.findIndex((e) => e.type === "turn_end");
const lastGate = seen.map((e) => e.type).lastIndexOf("gate");
expect(
  "nobody was told the work is ready before the checks were green",
  firstEnd >= 0 && !seen.slice(firstEnd, lastGate).some((e) => e.type === "status" && e.status !== "running"),
);
expect("fixed work can be committed", Boolean(threads.commit(fixed.id, "Fixed").commit));

// red for good
setGate("echo still broken; exit 1", 1);
const red = threads.create(project.id, "Hopeless work");
await settle(red.id);
const re = threads.store.events(red.id);
expect("it goes back to the agent as often as the project says, then stops", gates(red.id).length === 2 && gates(red.id).every((g) => !g.ok));
expect("red checks are red", redGate(re));
const state = threadState(threads.store.get(red.id)!, re, false);
expect("work with red checks needs you", state?.state === "needs-you" && state.detail.includes("still broken"));
expect(
  "Live shows red checks as a failure, and green ones as ready",
  laneOf(threads.store.get(red.id)!, "p", re, false).state === "fail" &&
    laneOf(threads.store.get(green.id)!, "p", threads.store.events(green.id), false).state === "done",
);
expect("a pair or a chain does not go on over red checks", outcome(re).result === "failed");
let refused: unknown;
try {
  threads.commit(red.id, "Broken");
} catch (e) {
  refused = e;
}
expect("a commit over red checks is refused", refused instanceof GateError && refused.status === 412);
expect("a person may commit anyway", Boolean(threads.commit(red.id, "Broken, on purpose", true).commit));

// a question waits for its answer first
setGate("echo never; exit 1");
const asks = threads.create(project.id, "ASK about the color");
await settle(asks.id);
expect("a turn that ends with a question is not checked", gates(asks.id).length === 0);

// a reviewer changes nothing, so there is nothing to check
const reviewer = threads.join(fixed.id, "[review] look at it", "Review", "reviewer");
await settle(reviewer.id);
expect("a reviewer's turn is not checked", gates(reviewer.id).length === 0);

// stopping
setGate("sleep 30");
const slow = threads.create(project.id, "Slow checks");
expect("slow checks start", await until(() => threads.isRunning(slow.id) && threads.store.events(slow.id).some((e) => e.type === "turn_end")));
expect(
  "Live shows that the checks run",
  laneOf(threads.store.get(slow.id)!, "p", threads.store.events(slow.id), true).segments.at(-1)?.label === "Running the checks",
);
expect("checks can be stopped", threads.stop(slow.id) && (await settle(slow.id)));
const se = threads.store.events(slow.id);
expect("stopped checks are not green, and nothing is sent to the agent", redGate(se) && !se.some((e) => e.type === "user" && e.auto === "gate"));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
