import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { commitAll, git } from "../threads/git.js";
import type { Project, ThreadStore } from "../threads/store.js";
import { LocalError } from "./errors.js";
import { EXTRAS, PROJECT_KINDS, agentsMd, firstJob, type ExtraId, type ProjectPlan } from "./kinds.js";

/**
 * Starts a project from scratch: a folder on this computer with its own git history and no
 * GitHub anywhere. It stays there until a person publishes it.
 */

const IGNORE = [".env", ".env.*", "!.env.example", "!.env.agents.example", "node_modules/", "dist/", "coverage/", "__pycache__/", ".venv/", ".DS_Store"];

export interface NewProject {
  name?: unknown;
  about?: unknown;
  kind?: unknown;
  stack?: unknown;
  extras?: unknown;
  /** where to make it; empty is ~/Garry/<name> */
  path?: unknown;
}

/** The folder a name gets: what every system and GitHub allow. */
export const folderName = (name: string): string =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

export function planOf(input: NewProject): ProjectPlan {
  const name = String(input.name ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!name || name.length > 64 || !folderName(name)) throw new LocalError("name: 1 to 64 characters, with a letter or a digit");
  const kind = PROJECT_KINDS.find((k) => k.id === (input.kind ?? "other"));
  if (!kind) throw new LocalError(`kind: one of ${PROJECT_KINDS.map((k) => k.id).join(", ")}`);
  const stack = input.stack ? kind.stacks.find((s) => s.id === input.stack) : kind.stacks[0];
  if (input.stack && !stack) throw new LocalError(`stack: one of ${kind.stacks.map((s) => s.id).join(", ") || "none for this kind"}`);
  const asked = Array.isArray(input.extras) ? input.extras.map(String) : [];
  const wrong = asked.find((e) => !kind.extras.includes(e as ExtraId));
  if (wrong !== undefined) throw new LocalError(`extras: ${wrong} is not one of ${kind.extras.join(", ") || "none for this kind"}`);
  const extras = (Object.keys(EXTRAS) as ExtraId[]).filter((e) => asked.includes(e));
  return {
    name,
    about: String(input.about ?? "")
      .trim()
      .slice(0, 2000),
    kind,
    stack,
    extras,
  };
}

const folderOf = (typed: string, name: string): string => {
  const path = typed.trim();
  if (!path) return join(homedir(), "Garry", folderName(name));
  return resolve(path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path);
};

export function createLocalProject(store: ThreadStore, input: NewProject, garryProject?: string): { project: Project; job: string } {
  const plan = planOf(input);
  const dir = folderOf(String(input.path ?? ""), plan.name);
  const existed = existsSync(dir);
  // never into a folder that holds something: the first commit would take it all
  if (existed && readdirSync(dir).some((f) => f !== ".DS_Store")) throw new LocalError(`${dir} is not empty: pick another name or folder`, 409);
  try {
    mkdirSync(dir, { recursive: true });
    git(dir, ["init", "-q", "-b", "main"]);
    writeFileSync(join(dir, "README.md"), `# ${plan.name}\n${plan.about ? `\n${plan.about}\n` : ""}`);
    writeFileSync(join(dir, "AGENTS.md"), agentsMd(plan));
    // Claude Code reads CLAUDE.md in every version, AGENTS.md only in newer ones
    writeFileSync(join(dir, "CLAUDE.md"), "@AGENTS.md\n");
    writeFileSync(join(dir, ".gitignore"), `${IGNORE.join("\n")}\n`);
    commitAll(dir, `Start ${plan.name}`);
  } catch (e) {
    if (!existed) rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  const { id } = store.addProject(dir, plan.name, garryProject);
  return { project: store.updateProject(id, { local: true }), job: firstJob(plan) };
}
