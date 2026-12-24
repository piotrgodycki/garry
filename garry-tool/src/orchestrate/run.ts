import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Delegate, Task } from "./delegate.js";
import type { Plan } from "./plan.js";

/**
 * A feature's pipeline run. Agents do the stages; a person stands at the gates:
 * after the spec, before implementing when a contract changes, and before
 * integrating. The run stops at a gate until it gets a yes, and stops when an
 * agent asks something or fails. Kept on disk, so it goes on after a restart.
 */

export type GateId = "spec" | "contracts" | "integrate";
export const GATE_IDS: readonly GateId[] = ["spec", "contracts", "integrate"];

export interface PipelineGate {
  id: GateId;
  /** the task this gate stands in front of (an index into the plan's tasks) */
  before: number;
  /** the stage that starts once the gate is passed */
  stage: string;
  title: string;
  status: "waiting" | "approved" | "declined";
  note?: string;
  at?: string;
}

export interface RunTask {
  stage: string;
  service?: string;
  status: "waiting" | "running" | "done" | "needs-you" | "failed";
  /** what the agent asked, wants a yes for, or what went wrong */
  said?: string;
}

export interface RunLine {
  /** the task it belongs to, or -1 for the run itself */
  task: number;
  text: string;
  at: string;
}

export interface PipelineRun {
  featureId: string;
  status: "running" | "gate" | "needs-you" | "done";
  /** the gate the run waits at */
  gate?: GateId;
  tasks: RunTask[];
  gates: PipelineGate[];
  log: RunLine[];
  startedAt: string;
  updatedAt: string;
}

export class RunError extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message);
  }
}

const TITLES: Record<GateId, string> = {
  spec: "The spec is written. Read it before the work is planned.",
  contracts: "This feature changes a contract. Look at the change before the services are built on it.",
  integrate: "The services are built, reviewed and tested. Say yes before they are integrated.",
};

/** Where a person stands in this plan. */
export function gatesOf(plan: Plan): Pick<PipelineGate, "id" | "before" | "stage" | "title">[] {
  const first = (stage: string) => plan.tasks.findIndex((t) => t.stage === stage);
  const out: Pick<PipelineGate, "id" | "before" | "stage" | "title">[] = [];
  const add = (id: GateId, before: number) => {
    if (before > 0 && before < plan.tasks.length) out.push({ id, before, stage: plan.tasks[before].stage, title: TITLES[id] });
  };
  const lastSpec = plan.tasks.map((t) => t.stage).lastIndexOf("spec");
  if (lastSpec >= 0) add("spec", lastSpec + 1);
  if (plan.feature.contractChanges.length) add("contracts", first("implement"));
  add("integrate", first("integrate"));
  return out;
}

const now = () => new Date().toISOString();
const MAX_LOG = 400;

export interface PipelineRunsOptions {
  /** no task starts while this says so (all agents are stopped) */
  paused?: () => boolean;
  /** a stage of the feature starts, or the whole run is done: where the feature's status moves */
  onStage?: (featureId: string, stage: string) => void;
}

export class PipelineRuns {
  private readonly working = new Map<string, Promise<void>>();
  private readonly delegates = new Map<string, Delegate>();
  private readonly listeners = new Map<string, Set<(run: PipelineRun) => void>>();

  constructor(
    private readonly dir: string,
    private readonly opts: PipelineRunsOptions = {},
  ) {}

  get(featureId: string): PipelineRun | null {
    const file = this.file(featureId);
    if (!existsSync(file)) return null;
    try {
      const run = JSON.parse(readFileSync(file, "utf8")) as PipelineRun;
      // a run cut off by a restart did not go on by itself: the task it was on waits for a person
      if (run.status === "running" && !this.working.has(featureId)) {
        for (const t of run.tasks)
          if (t.status === "running") Object.assign(t, { status: "needs-you", said: "Garry stopped while this ran. Start the run again." });
        run.status = "needs-you";
      }
      return run;
    } catch {
      return null;
    }
  }

  isRunning(featureId: string): boolean {
    return this.working.has(featureId);
  }

  /** Resolves when the run has stopped: at a gate, on a question or a failure, or at the end. */
  idle(featureId: string): Promise<void> {
    return this.working.get(featureId) ?? Promise.resolve();
  }

  /** Ends every task that runs now; each run then waits for a person. Returns how many were running. */
  stopAll(): number {
    const n = this.working.size;
    for (const d of this.delegates.values()) d.stop?.();
    return n;
  }

  subscribe(featureId: string, fn: (run: PipelineRun) => void): () => void {
    const set = this.listeners.get(featureId) ?? new Set();
    this.listeners.set(featureId, set);
    set.add(fn);
    return () => set.delete(fn);
  }

  /** Starts the feature's run, or goes on with it: from the first task that is not done, never past a gate. */
  start(plan: Plan, delegate: Delegate): PipelineRun {
    const id = plan.feature.id;
    let run = this.get(id);
    if (this.working.has(id)) return run!;
    // a plan that changed shape (a service added, a skill removed) starts a new run
    if (!run || run.status === "done" || run.tasks.length !== plan.tasks.length || run.tasks.some((t, i) => t.stage !== plan.tasks[i].stage))
      run = this.fresh(plan);
    this.go(run, plan, delegate);
    return run;
  }

  /** A person's yes or no at the gate the run waits at. A yes lets the run go on. */
  decide(plan: Plan, delegate: Delegate, gateId: GateId, approve: boolean, note = ""): PipelineRun {
    const run = this.get(plan.feature.id);
    if (!run) throw new RunError("this feature has no run yet");
    if (run.status !== "gate" || run.gate !== gateId)
      throw new RunError(run.status === "gate" ? `the run waits at the ${run.gate} gate` : "the run is not waiting at a gate");
    const gate = run.gates.find((g) => g.id === gateId)!;
    gate.status = approve ? "approved" : "declined";
    gate.at = now();
    const why = note.trim().slice(0, 500);
    if (why) gate.note = why;
    else delete gate.note;
    this.say(run, -1, `${approve ? "Approved" : "Declined"} at the ${gateId} gate${why ? `: ${why}` : ""}`);
    this.save(run);
    if (approve) this.go(run, plan, delegate);
    return run;
  }

  private fresh(plan: Plan): PipelineRun {
    return {
      featureId: plan.feature.id,
      status: "running",
      tasks: plan.tasks.map((t) => ({ stage: t.stage, ...(t.service ? { service: t.service } : {}), status: "waiting" })),
      gates: gatesOf(plan).map((g) => ({ ...g, status: "waiting" })),
      log: [],
      startedAt: now(),
      updatedAt: now(),
    };
  }

  private go(run: PipelineRun, plan: Plan, delegate: Delegate): void {
    run.status = "running";
    delete run.gate;
    this.save(run);
    this.delegates.set(run.featureId, delegate);
    const work = this.work(run, plan, delegate)
      .catch((e) => {
        run.status = "needs-you";
        this.say(run, -1, `The run stopped: ${e instanceof Error ? e.message : String(e)}`);
      })
      .finally(() => {
        this.working.delete(run.featureId);
        this.delegates.delete(run.featureId);
        this.save(run);
      });
    this.working.set(run.featureId, work);
  }

  private async work(run: PipelineRun, plan: Plan, delegate: Delegate): Promise<void> {
    for (let i = 0; i < plan.tasks.length; i++) {
      const state = run.tasks[i];
      if (state.status === "done") continue;
      const gate = run.gates.find((g) => g.before === i && g.status !== "approved");
      if (gate) {
        run.status = "gate";
        run.gate = gate.id;
        return;
      }
      if (this.opts.paused?.()) {
        run.status = "needs-you";
        this.say(run, -1, "All agents are stopped. Resume Garry, then start the run again.");
        return;
      }
      const task: Task = plan.tasks[i];
      if (i === 0 || plan.tasks[i - 1].stage !== task.stage) this.opts.onStage?.(run.featureId, task.stage);
      state.status = "running";
      delete state.said;
      this.save(run);
      try {
        const result = await delegate.run(task, (line) => this.say(run, i, line));
        if (result && result.outcome !== "done") {
          Object.assign(state, { status: "needs-you", said: result.said });
          run.status = "needs-you";
          return;
        }
        state.status = "done";
      } catch (e) {
        Object.assign(state, { status: "failed", said: e instanceof Error ? e.message : String(e) });
        run.status = "needs-you";
        return;
      }
      this.save(run);
    }
    run.status = "done";
    this.opts.onStage?.(run.featureId, "done");
  }

  private say(run: PipelineRun, task: number, text: string): void {
    run.log.push({ task, text: text.slice(0, 2000), at: now() });
    if (run.log.length > MAX_LOG) run.log.splice(0, run.log.length - MAX_LOG);
    for (const fn of this.listeners.get(run.featureId) ?? []) fn(run);
  }

  private save(run: PipelineRun): void {
    run.updatedAt = now();
    mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file(run.featureId)}.tmp`;
    writeFileSync(tmp, JSON.stringify(run, null, 2) + "\n", { mode: 0o600 });
    renameSync(tmp, this.file(run.featureId));
    for (const fn of this.listeners.get(run.featureId) ?? []) fn(run);
  }

  private file(featureId: string): string {
    return join(this.dir, `${featureId.replace(/[^A-Za-z0-9._-]/g, "_")}.json`);
  }
}
