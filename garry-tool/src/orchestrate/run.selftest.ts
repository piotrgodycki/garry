/**
 * A feature's pipeline run with a person at its gates: after the spec, before implementing when a
 * contract changes, and before integrating. Run with: pnpm -C garry-tool test:run
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { Task, TaskResult } from "./delegate.js";

const home = mkdtempSync(join(tmpdir(), "garry-run-"));
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("../threads/testdata/fake-claude.mjs", import.meta.url));

const { buildPlan } = await import("./plan.js");
const { PipelineRuns, RunError, gatesOf } = await import("./run.js");
const { LiveDelegate } = await import("./live.js");
const { createFeature } = await import("../registry/features.js");
const { defaultSkillsRoot } = await import("../paths.js");
const { createGarryServer } = await import("../server/server.js");

let failed = 0;
const expect = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  if (!ok) failed++;
};
const thrown = (f: () => unknown): unknown => {
  try {
    f();
  } catch (e) {
    return e;
  }
  return null;
};

const registry = join(home, "registry");
cpSync(fileURLToPath(new URL("../../testdata/registry/frontend", import.meta.url)), registry, { recursive: true });
const skills = defaultSkillsRoot();
const statusOf = (id: string) => {
  const dir = join(registry, "features");
  for (const f of readdirSync(dir)) {
    const src = readFileSync(join(dir, f), "utf8");
    if (new RegExp(`\\bid: ${id}\\b`).test(src)) return /status: (\S+)/.exec(src)?.[1] ?? "";
  }
  return "";
};

// --- where the gates are ---
const plan = buildPlan({ registry, skillsRoot: skills, featureId: "FEAT-123" });
const gates = gatesOf(plan);
const stageAt = (i: number) => plan.tasks[i]?.stage;
expect("a feature that changes a contract has three gates", gates.map((g) => g.id).join(",") === "spec,contracts,integrate", gates.map((g) => g.id).join(","));
expect("the spec gate comes right after the spec stage", stageAt(gates[0].before - 1) === "spec" && stageAt(gates[0].before) !== "spec");
expect("the contract gate comes before the first implement task", stageAt(gates[1].before) === "implement" && stageAt(gates[1].before - 1) !== "implement");
expect("the last gate comes before integrate", stageAt(gates[2].before) === "integrate");
const plain = createFeature(registry, { title: "No contract touched", services: ["shell"] });
const plainPlan = buildPlan({ registry, skillsRoot: skills, featureId: plain.id });
expect(
  "without a contract change there is no contract gate",
  gatesOf(plainPlan)
    .map((g) => g.id)
    .join(",") === "spec,integrate",
);

// --- a run stops at each gate and goes on only with a yes ---
const ran: string[] = [];
let answer: (task: Task) => TaskResult | void = () => undefined;
const delegate = {
  run: async (task: Task) => {
    ran.push(`${task.stage}:${task.service ?? "all"}`);
    const r = answer(task);
    if (r) return r;
  },
};
const moved: string[] = [];
const runs = new PipelineRuns(join(home, "runs"), { onStage: (_id, stage) => void moved.push(stage) });

let run = runs.start(plan, delegate);
await runs.idle(plan.feature.id);
run = runs.get(plan.feature.id)!;
expect(
  "the run stops after the spec and waits for you",
  run.status === "gate" && run.gate === "spec" && ran.every((r) => r.startsWith("spec")) && ran.length > 0,
  `${run.status} ${ran.join(" ")}`,
);
expect(
  "nothing after the gate has started",
  run.tasks.slice(gates[0].before).every((t) => t.status === "waiting"),
);
const before = ran.length;
runs.start(plan, delegate);
await runs.idle(plan.feature.id);
expect("starting again does not pass a gate", ran.length === before && runs.get(plan.feature.id)!.gate === "spec");
expect(
  "a gate that is not the one waiting cannot be answered",
  (thrown(() => runs.decide(plan, delegate, "integrate", true)) as { status?: number })?.status === 409,
);
expect("the feature's status has not moved past the gate", !moved.includes("plan") && !moved.includes("implement"), moved.join(","));

runs.decide(plan, delegate, "spec", false, "the goal is unclear");
await runs.idle(plan.feature.id);
run = runs.get(plan.feature.id)!;
expect(
  "a no is recorded with its note, and the run stays at the gate",
  run.status === "gate" && run.gates[0].status === "declined" && run.gates[0].note === "the goal is unclear" && ran.length === before,
);

runs.decide(plan, delegate, "spec", true);
await runs.idle(plan.feature.id);
run = runs.get(plan.feature.id)!;
expect(
  "after a yes the run goes on to the next gate",
  run.status === "gate" && run.gate === "contracts" && run.gates[0].status === "approved" && !!run.gates[0].at,
);
expect(
  "plan and design ran, implement did not",
  ran.some((r) => r.startsWith("plan")) && ran.some((r) => r.startsWith("design")) && !ran.some((r) => r.startsWith("implement")),
);
expect("the feature's status follows the stages that ran", moved.join(",") === "spec,plan,design", moved.join(","));

// --- the run survives a restart ---
const again = new PipelineRuns(join(home, "runs"));
expect(
  "the run is read back from disk, still at its gate",
  again.get(plan.feature.id)?.gate === "contracts" && again.get(plan.feature.id)?.gates[0].status === "approved",
);

// --- an agent that asks stops the run ---
answer = (task) => (task.stage === "implement" && task.service === plan.order[1] ? { outcome: "ask", said: "Which currency?" } : undefined);
runs.decide(plan, delegate, "contracts", true);
await runs.idle(plan.feature.id);
run = runs.get(plan.feature.id)!;
const asked = run.tasks.find((t) => t.status === "needs-you");
expect(
  "a question from an agent stops the run and shows the question",
  run.status === "needs-you" && asked?.said === "Which currency?" && asked.service === plan.order[1],
  run.status,
);
expect("the tasks after it did not run", !ran.some((r) => r === `implement:${plan.order[2]}`));
answer = () => undefined;
runs.start(plan, delegate);
await runs.idle(plan.feature.id);
run = runs.get(plan.feature.id)!;
expect(
  "starting again repeats the task that needed you and goes on",
  run.status === "gate" && run.gate === "integrate" && ran.filter((r) => r === `implement:${plan.order[1]}`).length === 2,
);

// --- a failed task stops the run ---
const failing = createFeature(registry, { title: "Breaks in plan", services: ["shell"] });
const failingPlan = buildPlan({ registry, skillsRoot: skills, featureId: failing.id });
const breaks = { run: async (task: Task) => (task.stage === "plan" ? Promise.reject(new Error("the model was not there")) : undefined) };
runs.start(failingPlan, breaks);
await runs.idle(failing.id);
runs.decide(failingPlan, breaks, "spec", true);
await runs.idle(failing.id);
const broken = runs.get(failing.id)!;
expect(
  "a failed task stops the run with what went wrong",
  broken.status === "needs-you" && broken.tasks.some((t) => t.status === "failed" && /not there/.test(t.said ?? "")),
  broken.status,
);

// --- the end ---
runs.decide(plan, delegate, "integrate", true);
await runs.idle(plan.feature.id);
run = runs.get(plan.feature.id)!;
expect("after the last yes the run finishes", run.status === "done" && run.tasks.every((t) => t.status === "done"));
expect("and the feature is done", moved[moved.length - 1] === "done", moved.join(","));
expect("a finished run has nothing left to answer", thrown(() => runs.decide(plan, delegate, "integrate", true)) instanceof RunError);

// --- the real delegate reads how the agent's turn ended ---
const globalCwd = join(home, "global");
mkdirSync(globalCwd);
const spec = plan.tasks[0];
const done = await new LiveDelegate({ feature: { id: "F-1", title: "a plain one" }, globalCwd, log: () => {} }).run(spec);
expect("a turn that ends well is done", done.outcome === "done");
const wants = await new LiveDelegate({ feature: { id: "F-2", title: "APPROVE this" }, globalCwd, log: () => {} }).run(spec);
expect("a turn that asks for a yes is not done", wants.outcome === "approve" && wants.said.length > 0, JSON.stringify(wants));
const asks = await new LiveDelegate({ feature: { id: "F-3", title: "MIDASK this" }, globalCwd, log: () => {} }).run(spec);
expect("a turn that asks a question is not done", asks.outcome === "ask", JSON.stringify(asks));

// --- over the API ---
const srv = createGarryServer({ registry, skills, routing: join(home, "none"), root: join(home, "ws-root") });
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
};
const api = createFeature(registry, { title: "Over the API", services: ["shell"] });
expect("a feature with no run says so", (await call("GET", `/api/features/${api.id}/run`)).body.run === null);
const noWs = await call("POST", `/api/features/${api.id}/run`);
expect("a run needs the feature's workspace first", noWs.status === 409 && /workspace/.test(String(noWs.body.error)), JSON.stringify(noWs));
expect("an unknown gate is refused", (await call("POST", `/api/features/${api.id}/gates/nope`, { approve: true })).status === 400);
expect("a gate of a feature with no run is refused", (await call("POST", `/api/features/${api.id}/gates/spec`, { approve: true })).status === 409);
expect(
  "a status can still be set by hand while no run exists",
  (await call("POST", `/api/features/${api.id}/status`, { status: "plan" })).status === 200 && statusOf(api.id) === "plan",
);

// with a workspace, the run starts, stops at its gate, and a phone or the dashboard answers it
const wsDir = join(home, "ws-root", api.id);
mkdirSync(join(wsDir, "shell"), { recursive: true });
writeFileSync(
  join(wsDir, ".garry-workspace.json"),
  JSON.stringify({ id: api.id, branch: `feat/${api.id}`, registry, repos: [{ service: "shell", dir: join(wsDir, "shell") }] }),
);
const started = await call("POST", `/api/features/${api.id}/run`);
expect("a run starts over the API", started.status === 200 && started.body.running === true, JSON.stringify(started.body).slice(0, 200));
const state = async () => (await call("GET", `/api/features/${api.id}/run`)).body as { run: { status: string; gate?: string } | null; running: boolean };
for (let i = 0; i < 200 && (await state()).running; i++) await new Promise((r) => setTimeout(r, 50));
expect(
  "it runs the spec with an agent and waits at the gate",
  (await state()).run?.status === "gate" && (await state()).run?.gate === "spec" && statusOf(api.id) === "spec",
);
const past = await call("POST", `/api/features/${api.id}/status`, { status: "implement" });
expect("the status cannot be moved past a gate by hand", past.status === 409 && statusOf(api.id) === "spec", JSON.stringify(past));
const hangUp = new AbortController();
const stream = await fetch(`${base}/api/features/${api.id}/stream`, { signal: hangUp.signal });
const chunk = new TextDecoder().decode((await stream.body!.getReader().read()).value);
hangUp.abort();
expect("the stream shows the run, not the preview", chunk.includes('"live":true') && chunk.includes('"gate":"spec"'), chunk.slice(0, 200));
const yes = await call("POST", `/api/features/${api.id}/gates/spec`, { approve: true, note: "looks right" });
expect("a yes at the gate is taken over the API", yes.status === 200);
for (let i = 0; i < 400 && (await state()).running; i++) await new Promise((r) => setTimeout(r, 50));
expect(
  "the run goes on to the next gate, and the status follows",
  (await state()).run?.gate === "integrate" && statusOf(api.id) === "test",
  `${(await state()).run?.gate} ${statusOf(api.id)}`,
);
srv.closeAllConnections?.();
await new Promise<void>((r) => srv.close(() => r()));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
