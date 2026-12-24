import type { ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import { STAGES } from "../orchestrate/plan.js";
import { LiveDelegate, missingWorktrees } from "../orchestrate/live.js";
import { GATE_IDS, PipelineRuns, RunError, type GateId, type PipelineRun } from "../orchestrate/run.js";
import { setFeatureStatus } from "../registry/features.js";
import type { ThreadManager } from "../threads/manager.js";
import { garryHome } from "./auth.js";
import { planFor } from "./features-routes.js";
import { CORS, json, readBody } from "./http.js";
import type { ServerConfig } from "./server.js";
import type { RouteGroup } from "./context.js";

/** The runs of this server: kept in ~/.garry/runs, moving a feature's status as its stages start. */
export function runsOf(cfg: ServerConfig, threads: ThreadManager): PipelineRuns {
  return (cfg.runs ??= new PipelineRuns(join(garryHome(), "runs"), {
    paused: () => threads.halted,
    onStage: (id, stage) => void setFeatureStatus(cfg.registry, id, stage),
  }));
}

const stageIndex = (s: string) => (s === "done" ? STAGES.length : (STAGES as readonly string[]).indexOf(s));

/** The gate that keeps a feature from being marked as this far along, if any. */
export function gateBefore(run: PipelineRun | null, status: string): GateId | null {
  if (!run) return null;
  const blocked = run.gates.find((g) => g.status !== "approved" && stageIndex(status) >= stageIndex(g.stage));
  return blocked?.id ?? null;
}

/** The run as it happens: the task that runs, what its agent says, the gate it waits at. */
function streamRun(res: ServerResponse, runs: PipelineRuns, first: PipelineRun, title: string, order: string[]): void {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", ...CORS });
  const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send("feature", { id: first.featureId, title, order, live: true });
  let lines = 0;
  let task = -1;
  let ended = false;
  const show = (run: PipelineRun) => {
    if (ended) return;
    const at = run.tasks.findIndex((t) => t.status === "running" || t.status === "needs-you" || t.status === "failed");
    const current = at >= 0 ? at : run.tasks.filter((t) => t.status === "done").length;
    if (current !== task && current < run.tasks.length) send("task", { index: (task = current) + 1, task: run.tasks[current] });
    for (const l of run.log.slice(lines)) send("log", { index: l.task + 1, text: l.text, at: l.at });
    lines = run.log.length;
    send("run", { status: run.status, gate: run.gate ?? null });
    if (run.status === "done") {
      ended = true;
      send("done", {});
      off();
      res.end();
    }
  };
  const off = runs.subscribe(first.featureId, show);
  res.on("close", () => {
    ended = true;
    off();
  });
  show(first);
}

/**
 * A feature's run with agents: start it or go on, see it, and answer its gates.
 * Paired devices may do all three; that is what a person in the loop is for.
 */
export const runRoutes: RouteGroup = async (req, res, path, ctx) => {
  const m = /^\/api\/features\/([^/]+)\/(run|stream|gates\/([^/]+))$/.exec(path);
  if (!m) return false;
  const { cfg } = ctx;
  const id = decodeURIComponent(m[1]);
  const runs = runsOf(cfg, ctx.services.threads);
  const what = m[2].startsWith("gates/") ? "gate" : m[2];

  if (what === "stream") {
    const run = req.method === "GET" ? runs.get(id) : null;
    // without a run, the plan's preview plays
    if (!run) return false;
    const plan = planFor(cfg, id);
    return streamRun(res, runs, run, plan.feature.title, plan.order);
  }
  if (what === "run" && req.method === "GET") return json(res, 200, { run: runs.get(id), running: runs.isRunning(id) });

  try {
    if (what === "run" && req.method === "POST") {
      const plan = planFor(cfg, id);
      if (ctx.services.threads.halted) return json(res, 423, { error: "all agents are stopped: resume Garry first" });
      const missing = missingWorktrees(plan);
      if (missing.length) return json(res, 409, { error: `make the feature's workspace first (garry ws create ${id}): no worktree for ${missing.join(", ")}` });
      const delegate = new LiveDelegate({ feature: plan.feature, globalCwd: resolve(cfg.registry), log: () => {}, store: ctx.services.threads.store });
      return json(res, 200, { run: runs.start(plan, delegate), running: true });
    }
    if (what === "gate" && req.method === "POST") {
      const gate = decodeURIComponent(m[3]) as GateId;
      if (!GATE_IDS.includes(gate)) return json(res, 400, { error: `gate: one of ${GATE_IDS.join(", ")}` });
      const body = (await readBody(req)) as { approve?: unknown; note?: unknown };
      if (typeof body.approve !== "boolean") return json(res, 400, { error: "approve: true or false" });
      const plan = planFor(cfg, id);
      const delegate = new LiveDelegate({ feature: plan.feature, globalCwd: resolve(cfg.registry), log: () => {}, store: ctx.services.threads.store });
      return json(res, 200, { run: runs.decide(plan, delegate, gate, body.approve, typeof body.note === "string" ? body.note : "") });
    }
  } catch (e) {
    if (e instanceof RunError) return json(res, e.status, { error: e.message });
    throw e;
  }
  return false;
};
