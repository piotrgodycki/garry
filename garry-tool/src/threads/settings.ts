/**
 * What Garry may do with a project's git remote. Agents never push themselves;
 * only a person does, from Garry, after these checks.
 */

export type PushMode = "ask" | "allow" | "never";

export interface ProjectSettings {
  /** ask: show what will be pushed and wait for a yes; allow: push when asked to open a PR; never: no pushes from Garry */
  push: PushMode;
  /** the branch pull requests target; empty is the repository's default branch */
  baseBranch: string;
  branchPrefix: string;
  /** branches Garry never pushes to; * matches anything */
  protectedBranches: string[];
  draftPr: boolean;
  /** a commit with a file over this many tokens (bytes / 4) is refused, so agents can read files whole; 0 turns it off */
  maxFileTokens: number;
  /** the project's checks: one command Garry runs in the worktree after an agent's turn; empty runs none */
  gate: string;
  /** how many times a red result goes back to the agent before Garry asks a person */
  gateRetries: number;
  /** a turn that takes longer is stopped and waits for a person; 0 is no limit */
  turnMinutes: number;
  /** how many agents may work in this repository at once; the rest wait their turn; 0 is no limit */
  maxAgents: number;
  /** what the agents of this repository may cost in a day, in dollars as Claude Code reports them; 0 is no budget */
  dailyBudgetUsd: number;
  /**
   * what Garry does by itself once the checks are green and the reviewer approved:
   * 1 nothing, 2 commits the work, 3 commits it and opens a draft pull request. It never merges.
   */
  autonomy: Autonomy;
  /**
   * who pays for a turn. any: whatever Claude Code finds (an API key in the environment wins over the plan);
   * plan: the Claude plan only, so no API key or token reaches the agent
   */
  billing: "any" | "plan";
  /** a turn that Claude Code estimates has cost more than this many dollars is stopped; 0 is no stop */
  turnBudgetUsd: number;
  /** what the checks are kept from: nothing more than Garry's own tokens (off), every secret in the environment, or secrets and the network */
  gateSandbox: "off" | "secrets" | "network";
  /** a reminder that the repository's full quality review is due, every this many days; 0 is no reminder. Garry never starts it by itself */
  reviewEveryDays: number;
  /** how hard the model thinks: low, medium, high, or empty to leave it to the model */
  effort: "" | "low" | "medium" | "high";
}

export type Autonomy = 1 | 2 | 3;

/**
 * Who pays unless a repository says otherwise: the Claude plan. A server someone deployed with an API
 * key of its own asks for the API by name, with GARRY_BILLING=any.
 */
export const defaultBilling = (env: NodeJS.ProcessEnv = process.env): ProjectSettings["billing"] => (env.GARRY_BILLING === "any" ? "any" : "plan");

export const DEFAULT_SETTINGS: ProjectSettings = {
  push: "ask",
  baseBranch: "",
  branchPrefix: "garry/",
  protectedBranches: ["main", "master", "develop", "release/*"],
  draftPr: false,
  maxFileTokens: 5000,
  gate: "",
  gateRetries: 2,
  turnMinutes: 20,
  maxAgents: 2,
  dailyBudgetUsd: 15,
  autonomy: 1,
  billing: defaultBilling(),
  turnBudgetUsd: 2,
  effort: "",
  gateSandbox: "off",
  reviewEveryDays: 7,
};

export class SettingsError extends Error {
  readonly status = 400;
}

/** A name git accepts for a branch (a subset of git check-ref-format). */
const branchOk = (s: string) => /^[A-Za-z0-9._/-]+$/.test(s) && !/(^[/.-])|\/\/|\.\.|@\{|\.lock$|\/$|\.$/.test(s) && s.length <= 100;

export function settingsOf(stored: Partial<ProjectSettings> | undefined): ProjectSettings {
  return { ...DEFAULT_SETTINGS, ...(stored ?? {}), protectedBranches: [...(stored?.protectedBranches ?? DEFAULT_SETTINGS.protectedBranches)] };
}

export function applySettings(current: ProjectSettings, input: unknown): ProjectSettings {
  if (!input || typeof input !== "object") throw new SettingsError("settings: an object");
  const i = input as Record<string, unknown>;
  const next = { ...current, protectedBranches: [...current.protectedBranches] };
  if (i.push !== undefined) {
    if (!["ask", "allow", "never"].includes(String(i.push))) throw new SettingsError("push: ask, allow or never");
    next.push = i.push as PushMode;
  }
  if (i.baseBranch !== undefined) {
    const b = String(i.baseBranch).trim();
    if (b && !branchOk(b)) throw new SettingsError(`baseBranch: ${b} is not a branch name`);
    next.baseBranch = b;
  }
  if (i.branchPrefix !== undefined) {
    const p = String(i.branchPrefix).trim();
    // the prefix plus a name must still be a branch name
    if (p.length > 40 || !branchOk(`${p}x`)) throw new SettingsError("branchPrefix: letters, digits, . _ - and /, up to 40");
    next.branchPrefix = p;
  }
  if (i.protectedBranches !== undefined) {
    const list = Array.isArray(i.protectedBranches) ? i.protectedBranches : String(i.protectedBranches).split(",");
    const clean = [...new Set(list.map((x) => String(x).trim()).filter(Boolean))];
    if (clean.length > 30 || clean.some((x) => !/^[A-Za-z0-9._/*-]{1,100}$/.test(x)))
      throw new SettingsError("protectedBranches: branch names or patterns with *, up to 30");
    next.protectedBranches = clean;
  }
  if (i.draftPr !== undefined) next.draftPr = i.draftPr === true || i.draftPr === "true";
  if (i.maxFileTokens !== undefined) {
    const n = Number(i.maxFileTokens);
    if (!Number.isInteger(n) || (n !== 0 && (n < 500 || n > 100_000))) throw new SettingsError("maxFileTokens: 0 (off) or 500 to 100000");
    next.maxFileTokens = n;
  }
  if (i.gate !== undefined) {
    const g = String(i.gate).trim();
    if (g.length > 500 || /[\r\n]/.test(g)) throw new SettingsError("gate: one command on one line, up to 500 characters");
    next.gate = g;
  }
  if (i.gateRetries !== undefined) {
    const n = Number(i.gateRetries);
    if (!Number.isInteger(n) || n < 0 || n > 5) throw new SettingsError("gateRetries: 0 to 5");
    next.gateRetries = n;
  }
  const whole = (key: "turnMinutes" | "maxAgents" | "reviewEveryDays", max: number) => {
    if (i[key] === undefined) return;
    const n = Number(i[key]);
    if (!Number.isInteger(n) || n < 0 || n > max) throw new SettingsError(`${key}: 0 (no limit) to ${max}`);
    next[key] = n;
  };
  whole("turnMinutes", 240);
  whole("maxAgents", 20);
  whole("reviewEveryDays", 365);
  if (i.dailyBudgetUsd !== undefined) {
    const n = typeof i.dailyBudgetUsd === "string" && !i.dailyBudgetUsd.trim() ? NaN : Number(i.dailyBudgetUsd);
    if (!Number.isFinite(n) || n < 0 || n > 10_000) throw new SettingsError("dailyBudgetUsd: 0 (no budget) to 10000");
    next.dailyBudgetUsd = n;
  }
  if (i.billing !== undefined) {
    if (i.billing !== "any" && i.billing !== "plan") throw new SettingsError("billing: any or plan");
    next.billing = i.billing;
  }
  if (i.turnBudgetUsd !== undefined) {
    const n = typeof i.turnBudgetUsd === "string" && !i.turnBudgetUsd.trim() ? NaN : Number(i.turnBudgetUsd);
    if (!Number.isFinite(n) || n < 0 || n > 1000) throw new SettingsError("turnBudgetUsd: 0 (no stop) to 1000");
    next.turnBudgetUsd = n;
  }
  if (i.gateSandbox !== undefined) {
    if (!["off", "secrets", "network"].includes(String(i.gateSandbox))) throw new SettingsError("gateSandbox: off, secrets or network");
    next.gateSandbox = i.gateSandbox as ProjectSettings["gateSandbox"];
  }
  if (i.effort !== undefined) {
    if (!["", "low", "medium", "high"].includes(String(i.effort))) throw new SettingsError("effort: low, medium, high, or empty");
    next.effort = i.effort as ProjectSettings["effort"];
  }
  if (isProtected(`${next.branchPrefix}work`, next.protectedBranches))
    throw new SettingsError("branchPrefix: Garry's branches would be protected and could never be pushed");
  if (i.autonomy !== undefined) {
    const n = Number(i.autonomy);
    if (n !== 1 && n !== 2 && n !== 3)
      throw new SettingsError("autonomy: 1 (you commit), 2 (Garry commits approved work) or 3 (and opens a draft pull request)");
    next.autonomy = n;
  }
  // level 3 pushes without asking, so the project has to allow that in so many words
  if (next.autonomy === 3 && next.push !== "allow")
    throw new SettingsError("autonomy 3 opens pull requests by itself: set push to allow, or lower autonomy first");
  return next;
}

export function isProtected(branch: string, patterns: string[]): boolean {
  return patterns.some((p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`).test(branch));
}

/** Why a push of this branch is refused, or null when it may go ahead. */
export function pushRefusal(s: ProjectSettings, branch: string, base: string): string | null {
  if (s.push === "never") return "pushing is turned off for this project (Build, project settings)";
  if (branch === base) return `${branch} is the branch pull requests go into; Garry pushes only its own branches`;
  if (isProtected(branch, s.protectedBranches)) return `${branch} is protected in this project's settings`;
  return null;
}
