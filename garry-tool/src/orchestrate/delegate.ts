export interface Task {
  stage: string;
  scope: "global" | "service";
  service?: string;
  repo?: string;
  agent: string;
  model: string;
  skills: string[];
  /** folders holding the SKILL.md of each skill that has one, for the agent to read */
  skillDirs?: string[];
}

/** How a task's turn ended: done, or waiting on a person with a question or a request for a yes. */
export interface TaskResult {
  outcome: "done" | "ask" | "approve";
  said: string;
}

export interface Delegate {
  /** nothing returned counts as done; a thrown error fails the task */
  run(task: Task, log?: (line: string) => void): Promise<TaskResult | void> | TaskResult | void;
  /** ends the task that runs now, if any */
  stop?(): void;
}

export function describe(task: Task): string {
  const who = task.scope === "service" ? (task.service ?? "service") : "supervisor";
  const loc = task.repo ? `  (${task.repo})` : "";
  return `[${task.stage}] ${who} via ${task.agent}:${task.model}${loc}\n    skills: ${task.skills.join(", ") || "(none)"}`;
}

/** Logs what it would delegate instead of calling a model, so orchestration can be inspected and tested. */
export class DryRunDelegate implements Delegate {
  run(task: Task): void {
    console.log(describe(task));
  }
}
