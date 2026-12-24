import type { ChildProcess } from "node:child_process";
import { runTurn } from "../threads/agent.js";
import type { ThreadEvent } from "../threads/store.js";
import { describe, type Delegate, type Task, type TaskResult } from "./delegate.js";
import { turnOutcome } from "../status/outcome.js";
import type { Plan } from "./plan.js";

/**
 * Hands each task of the plan to an agent: one turn of Claude Code, with the model the
 * routing chose and the folders of the stage's skills. A global stage runs in the
 * registry; a service stage runs only in that service's worktree, never anywhere else.
 */

export interface LiveDelegateOptions {
  feature: { id: string; title: string };
  /** where the stages that are not per service run: the registry */
  globalCwd: string;
  log?: (line: string) => void;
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

export class LiveDelegate implements Delegate {
  private child: ChildProcess | null = null;

  constructor(private readonly opts: LiveDelegateOptions) {}

  stop(): void {
    this.child?.kill("SIGTERM");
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
    log(describe(task));
    let said = "";
    const turn = runTurn(
      {
        cwd: task.scope === "service" ? task.repo! : this.opts.globalCwd,
        prompt: taskPrompt(this.opts.feature, task),
        sessionId: null,
        model: task.model,
        addDirs: task.skillDirs,
        // a review reads and reports; it is given no way to edit
        role: task.stage === "review" ? "reviewer" : undefined,
      },
      (e) => {
        if (e.type === "text") said = e.text;
        const l = line(e);
        if (l) log(l);
      },
    );
    this.child = turn.child;
    const { ok } = await turn.done;
    this.child = null;
    if (!ok) throw new Error(`[${task.stage}] ${who} failed; the stages after it did not run`);
    const end = turnOutcome(said);
    return end.kind === "ask" || end.kind === "approve" ? { outcome: end.kind, said: end.detail } : { outcome: "done", said };
  }
}
