/**
 * The live delegate: `garry feature --live` hands each task of the plan to an agent
 * (Claude Code, here the stand-in testdata/fake-claude.mjs) instead of only printing it.
 * Run with: pnpm -C garry-tool test:delegate
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPlan, runPlan } from "./plan.js";
import { LiveDelegate, missingWorktrees, taskPrompt } from "./live.js";
import { runFeature } from "../commands/feature.js";
import { createFeature } from "../registry/features.js";
import { defaultSkillsRoot } from "../paths.js";

process.env.GARRY_HOME = mkdtempSync(join(tmpdir(), "garry-delegate-home-"));
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("../threads/testdata/fake-claude.mjs", import.meta.url));
const home = mkdtempSync(join(tmpdir(), "garry-delegate-"));
const argsFile = join(home, "args.jsonl");
process.env.GARRY_FAKE_ARGS = argsFile;

let failed = 0;
const expect = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  if (!ok) failed++;
};
const rejects = async (fn: () => Promise<unknown>): Promise<string | null> => {
  try {
    await fn();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};
type Call = { system: string; dirs: string[]; model: string | null; cwd: string };
const calls = (): Call[] =>
  existsSync(argsFile)
    ? readFileSync(argsFile, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Call)
    : [];
const reset = () => writeFileSync(argsFile, "");
const notes = (dir: string) => (existsSync(join(dir, "NOTES.md")) ? readFileSync(join(dir, "NOTES.md"), "utf8") : "");
const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  const log = console.log;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
  }
};

const registry = join(home, "registry");
cpSync(fileURLToPath(new URL("../../testdata/registry/frontend", import.meta.url)), registry, { recursive: true });
const skills = defaultSkillsRoot();
const plan = buildPlan({ registry, skillsRoot: skills, featureId: "FEAT-123" });
const feature = { id: plan.feature.id, title: plan.feature.title };

// what an agent is given
const withDirs = plan.tasks.filter((t) => (t.skillDirs ?? []).length > 0);
expect("tasks carry the folders of their skills", withDirs.length > 0 && withDirs.every((t) => t.skillDirs!.every((d) => existsSync(join(d, "SKILL.md")))));
const implement = plan.tasks.find((t) => t.stage === "implement")!;
const prompt = taskPrompt(feature, implement);
expect(
  "the prompt names the feature, stage, service and skills",
  prompt.includes("FEAT-123") &&
    prompt.includes(feature.title) &&
    prompt.includes("implement") &&
    prompt.includes(implement.service!) &&
    implement.skills.every((s) => prompt.includes(s)),
);

// one task at a time
const globalCwd = join(home, "global");
mkdirSync(globalCwd);
const repo = join(home, "repo");
mkdirSync(repo);
const live = new LiveDelegate({ feature, globalCwd, log: () => {} });
const spec = plan.tasks.find((t) => t.stage === "spec")!;
reset();
await live.run(spec);
let c = calls();
expect("a global stage runs once in the global folder", c.length === 1 && c[0].cwd === globalCwd && notes(globalCwd).includes("spec"));
expect("with the stage's model", c[0]?.model === spec.model);
expect("and its skills' folders", JSON.stringify(c[0]?.dirs ?? []) === JSON.stringify(spec.skillDirs ?? []));

reset();
await live.run({ ...implement, repo });
c = calls();
expect("a service stage runs in that service's worktree", c.length === 1 && c[0].cwd === repo && notes(repo).includes(implement.service!));

reset();
const noRepo = await rejects(() => live.run({ ...implement, repo: undefined }));
expect("a service stage without a worktree is refused before any model runs", noRepo !== null && calls().length === 0);

const failing = new LiveDelegate({ feature: { id: "FEAT-9", title: "FAIL on purpose" }, globalCwd, log: () => {} });
expect("a failed turn fails the task", (await rejects(() => failing.run(spec))) !== null);

// the plan as a whole
const fail = createFeature(registry, { title: "FAIL fast" });
const failPlan = buildPlan({ registry, skillsRoot: skills, featureId: fail.id });
reset();
await rejects(() => runPlan(failPlan, new LiveDelegate({ feature: { id: fail.id, title: fail.title }, globalCwd, log: () => {} })));
expect("the pipeline stops at the first failed stage", calls().length === 1 && failPlan.tasks.length > 1);

expect("missing worktrees are listed", JSON.stringify(missingWorktrees(plan)) === JSON.stringify(plan.order));

// garry feature
reset();
await quiet(() => runFeature(["FEAT-123", "--registry", registry, "--skills", skills]));
expect("garry feature stays a dry run by default", calls().length === 0 && !notes(registry));

reset();
const noWs = await quiet(() => rejects(() => runFeature(["FEAT-123", "--live", "--registry", registry, "--skills", skills])));
expect("--live without a workspace says to make one, and runs nothing", (noWs ?? "").includes("garry ws") && calls().length === 0);

const ws = join(home, "ws");
mkdirSync(ws);
const repos = plan.order.map((service) => ({ service, dir: join(ws, service) }));
for (const r of repos) mkdirSync(r.dir);
writeFileSync(join(ws, ".garry-workspace.json"), JSON.stringify({ id: "FEAT-123", branch: "feat/FEAT-123", registry, repos }));
reset();
const live123 = (...more: string[]) => quiet(() => runFeature(["FEAT-123", ...more, "--registry", registry, "--skills", skills, "--ws", ws]));
await live123("--live");
const specTasks = plan.tasks.filter((t) => t.stage === "spec").length;
expect("--live stops after the spec and waits for a yes", calls().length === specTasks, `${calls().length} of ${specTasks}`);
await live123("--live");
expect("running it again does not pass the gate", calls().length === specTasks);
await live123("--decline", "spec", "--note", "not yet");
expect("a no keeps it there", calls().length === specTasks);
expect("a gate that is not waiting is refused", (await rejects(() => live123("--approve", "integrate"))) !== null && calls().length === specTasks);
await live123("--approve", "spec");
expect("after a yes it runs up to the contract gate", calls().length === plan.tasks.findIndex((t) => t.stage === "implement"));
await live123("--approve", "contracts");
await live123("--approve", "integrate");
c = calls();
const perService = plan.tasks.filter((t) => t.scope === "service").length / plan.order.length;
expect("--live runs every task of the plan", c.length === plan.tasks.length, `${c.length} of ${plan.tasks.length}`);
expect("global stages run in the registry", c.filter((x) => x.cwd === registry).length === plan.tasks.length - plan.order.length * perService);
expect(
  "each service's stages run in its worktree",
  repos.every((r) => c.filter((x) => x.cwd === r.dir).length === perService),
);
const order = c.filter((x) => x.cwd !== registry).map((x) => repos.find((r) => r.dir === x.cwd)!.service);
expect("in delegation order", JSON.stringify(order.slice(0, plan.order.length)) === JSON.stringify(plan.order));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
