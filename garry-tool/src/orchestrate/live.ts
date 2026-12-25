import type { ChildProcess } from "node:child_process";
import { runTurn } from "../threads/agent.js";
import type { ThreadEvent, ThreadStore } from "../threads/store.js";
import { gateFix, gateSummary, runGate, type GateRunner, type RunningGate } from "../threads/gate.js";
import { git } from "../threads/git.js";
import { agentKeys, gateAccess } from "../threads/agent-keys.js";
import { projectFor, recordTurn } from "../threads/ledger.js";
import { overBudget } from "../threads/limits.js";
import { DEFAULT_SETTINGS } from "../threads/settings.js";
import { basename } from "node:path";
import { describe, type Delegate, type Task, type TaskResult } from "./delegate.js";
import { turnOutcome } from "../status/outcome.js";
import type { Plan } from "./plan.js";

/**
 * Hands each task of the plan to an agent: one turn of Claude Code, with the model the
 * routing chose and the folders of the stage's skills. A global stage runs in the
 * registry; a service stage runs only in that service's worktree, never anywhere else.
 *
 * A task that changes a repository Build knows works under that repository's settings:
 * who pays, what a turn and a day may cost, how long a turn may take, and its checks.
 */

export interface LiveDelegateOptions {
  feature: { id: string; title: string };
  /** where the stages that are not per service run: the registry */
  globalCwd: string;
  log?: (line: string) => void;
  /** Build's repositories: a task that changes one of them works under its settings, and its turns are counted */
  store?: ThreadStore;
  gate?: GateRunner;
  /** how long a minute is, for tests */
  minuteMs?: number;
}

export function taskPrompt(feature: { id: string; title: string }, task: Task): string {
  const where = task.scope === "service" ? ` for the service ${task.service}` : "";
  return [
    `Feature ${feature.id}: ${feature.title}`,
    `Stage: ${task.stage}${where}, as ${task.agent}.`,
    task.skills.length ? `Skills for this stage: ${task.skills.join(", ")}. Follow the SKILL.md of each one you were given a folder for.` : "",
    `Do the ${task.stage} work of this feature here, then summarize what you changed.`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The services of the plan with no worktree to work in. */
export function missingWorktrees(plan: Plan): string[] {
  const have = new Set(plan.tasks.filter((t) => t.scope === "service" && t.repo).map((t) => t.service));
  return plan.order.filter((s) => !have.has(s));
}

function line(e: ThreadEvent): string | null {
  if (e.type === "text") return `    ${e.text.split("\n").join("\n    ")}`;
  if (e.type === "tool") return `    > ${e.name} ${e.summary}`;
  if (e.type === "error") return `    error: ${e.message}`;
  return null;
}

interface Turn {
  ok: boolean;
  said: string;
  sessionId: string | null;
  /** the plan's limit stopped it: what Claude Code said about it */
  limit?: string;
  timedOut?: boolean;
}

export class LiveDelegate implements Delegate {
  private child: ChildProcess | null = null;
  private checks: RunningGate | null = null;

  constructor(private readonly opts: LiveDelegateOptions) {}

  stop(): void {
    this.child?.kill("SIGTERM");
    this.checks?.stop();
  }

  async run(task: Task, into?: (line: string) => void): Promise<TaskResult> {
    const out = this.opts.log ?? console.log;
    const log = (l: string) => {
      into?.(l);
      out(l);
    };
    const who = task.scope === "service" ? (task.service ?? "service") : "supervisor";
    if (task.scope === "service" && !task.repo)
      throw new Error(`[${task.stage}] ${who} has no worktree: make the workspace first (garry ws create ${this.opts.feature.id})`);
    const cwd = task.scope === "service" ? task.repo! : this.opts.globalCwd;
    const store = this.opts.store;
    const project = store ? projectFor(store, cwd) : null;
    const settings = store && project ? store.settings(project.id) : null;
    const over = store && project ? overBudget(store, project.id) : null;
    if (over) throw new Error(`[${task.stage}] ${who}: ${over.message}`);
    log(describe(task));
    // a review changes nothing, and the registry is not a repository with checks of its own
    const command = task.scope === "service" && task.stage !== "review" ? (settings?.gate ?? "") : "";
    const baseSha = command ? git(cwd, ["rev-parse", "HEAD"]).trim() : "";

    let prompt = taskPrompt(this.opts.feature, task);
    let sessionId: string | null = null;
    for (let reds = 0; ; reds++) {
      const turn = await this.turn(task, cwd, prompt, sessionId, reds > 0, log);
      sessionId = turn.sessionId;
      if (turn.limit) return { outcome: "ask", said: turn.limit };
      if (turn.timedOut) {
        const m = settings?.turnMinutes ?? DEFAULT_SETTINGS.turnMinutes;
        throw new Error(`[${task.stage}] ${who}: the turn ran longer than ${m} minute${m === 1 ? "" : "s"} and was stopped`);
      }
      if (!turn.ok) throw new Error(`[${task.stage}] ${who} failed; the stages after it did not run`);
      const end = turnOutcome(turn.said);
      if (end.kind === "ask" || end.kind === "approve") return { outcome: end.kind, said: end.detail };
      if (!command) return { outcome: "done", said: turn.said };

      log(`    checks: ${command}`);
      this.checks = (this.opts.gate ?? runGate)({ cwd, command, baseSha, sandbox: settings?.gateSandbox, ...(project ? gateAccess(project.path) : {}) });
      const checked = await this.checks.done;
      this.checks = null;
      if (checked.ok) return { outcome: "done", said: turn.said };
      const red = `The checks are red: ${gateSummary(checked.output) || "look at what they printed"}`;
      log(`    ${red}`);
      if (checked.stopped || reds >= (settings?.gateRetries ?? 0)) return { outcome: "ask", said: red };
      prompt = gateFix(command, checked.output);
    }
  }

  /** One turn of the task's agent, under the repository's limits, written into the ledger. */
  private async turn(task: Task, cwd: string, prompt: string, sessionId: string | null, fix: boolean, log: (l: string) => void): Promise<Turn> {
    const store = this.opts.store;
    const project = store ? projectFor(store, cwd) : null;
    // a folder Build does not know still runs under Garry's defaults for who pays and what a turn may take
    const settings = store && project ? store.settings(project.id) : DEFAULT_SETTINGS;
    const result: Turn = { ok: false, said: "", sessionId };
    let why = "";
    const turn = runTurn(
      {
        cwd,
        prompt,
        sessionId,
        model: task.model,
        addDirs: task.skillDirs,
        // a review reads and reports; it is given no way to edit
        role: task.stage === "review" ? "reviewer" : undefined,
        planOnly: settings?.billing === "plan",
        maxBudgetUsd: settings?.turnBudgetUsd || undefined,
        effort: settings?.effort || undefined,
        ...(project ? { repo: project.path, keys: agentKeys(project.path)?.keys } : {}),
      },
      (e) => {
        if (e.type === "text") result.said = e.text;
        if (e.type === "error") why = e.message;
        if (e.type === "turn_end") {
          if (e.limit) result.limit = why || "The Claude plan's usage limit was reached.";
          if (store)
            recordTurn(store, {
              ...(project ? { projectId: project.id } : {}),
              project: project?.name ?? basename(cwd),
              stage: task.stage,
              model: task.model,
              costUsd: e.costUsd,
              billed: e.billed,
              ...(e.limit ? { limit: true } : {}),
              ...(fix ? { fix: true } : {}),
              at: e.at,
            });
        }
        const l = line(e);
        if (l) log(l);
      },
    );
    this.child = turn.child;
    const minutes = settings?.turnMinutes ?? 0;
    const timer = minutes
      ? setTimeout(
          () => {
            result.timedOut = true;
            turn.child.kill("SIGTERM");
          },
          minutes * (this.opts.minuteMs ?? 60_000),
        )
      : null;
    const done = await turn.done;
    if (timer) clearTimeout(timer);
    this.child = null;
    return { ...result, ok: done.ok, sessionId: done.sessionId ?? sessionId };
  }
}
