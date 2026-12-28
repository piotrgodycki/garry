import { basename, join } from "node:path";
import { GitHub } from "../github/client.js";
import { gitAuthArgs } from "../github/connect.js";
import { createRepo, proposeRepo } from "../github/create-repo.js";
import { GateError, HaltedError, PushError } from "../threads/errors.js";
import { gateAccess } from "../threads/agent-keys.js";
import { runGate } from "../threads/gate.js";
import { currentBranch, git, gitSaid, isAncestor, remoteSlug } from "../threads/git.js";
import type { ThreadManager } from "../threads/manager.js";
import type { Project } from "../threads/store.js";
import { LocalError } from "./errors.js";

/**
 * Publishing the first version of a project made on this computer: one yes from a person sends
 * the version they looked at to GitHub, into a repository Garry makes or an empty one of theirs.
 * From then on the project works like any other: every change is a pull request.
 */

export interface PublishPreview {
  branch: string;
  /** the version this preview is about; publishing anything else is refused */
  sha: string;
  total: number;
  commits: { sha: string; subject: string }[];
  /** the folder has edits that are not committed: they stay here */
  uncommitted: boolean;
  /** work that is not in this version */
  waiting: { id: string; title: string }[];
  gate: string;
  checking: boolean;
  /** the checks' result on exactly this version; null when they did not run on it */
  check: { ok: boolean; output: string; seconds: number } | null;
  connected: boolean;
  /** already set as origin, from an earlier try */
  remote: string | null;
  create: { owner: string; name: string } | null;
  refused: string | null;
}

export interface PublishRequest {
  confirmed?: boolean;
  sha?: string;
  ignoreChecks?: boolean;
  /** an empty repository the person made: owner/name */
  repo?: string;
  create?: { owner?: string; name?: string; private?: boolean };
}

const checking = new Set<string>();
const MAX_COMMITS = 50;

function version(project: Project): { branch: string; sha: string } {
  const branch = currentBranch(project.path);
  if (!branch) throw new LocalError(`${project.path} is not on a branch: check one out first`, 409);
  return { branch, sha: git(project.path, ["rev-parse", "HEAD"]).trim() };
}

const mustBeLocal = (project: Project) => {
  if (!project.local) throw new LocalError("this project is already published", 409);
};

export async function publishPreview(threads: ThreadManager, project: Project, token: string | undefined): Promise<PublishPreview> {
  mustBeLocal(project);
  const { branch, sha } = version(project);
  const settings = threads.store.settings(project.id);
  const slug = remoteSlug(project.path);
  const seen = new Set<string>();
  const waiting = threads.store
    .threads(project.id)
    // one line for each copy, whoever works in it
    .filter((t) => t.role !== "reviewer" && !t.accepted && !seen.has(t.worktree) && seen.add(t.worktree))
    .map((t) => ({ id: t.id, title: t.title }));
  return {
    branch,
    sha,
    total: Number(git(project.path, ["rev-list", "--count", "HEAD"])),
    commits: git(project.path, ["log", `-${MAX_COMMITS}`, "--format=%h%x09%s"])
      .split("\n")
      .filter(Boolean)
      .map((l) => ({ sha: l.slice(0, l.indexOf("\t")), subject: l.slice(l.indexOf("\t") + 1) })),
    uncommitted: git(project.path, ["status", "--porcelain"]).trim() !== "",
    waiting,
    gate: settings.gate,
    checking: checking.has(project.id),
    check: project.check?.sha === sha && project.check.command === settings.gate ? project.check : null,
    connected: Boolean(token),
    remote: slug ? `${slug.owner}/${slug.name}` : null,
    // the folder's name, which already is what GitHub allows
    create: slug ? null : await proposeRepo({ path: project.path, name: basename(project.path) }, token),
    refused: settings.push === "never" ? "pushing is turned off for this project (its settings)" : null,
  };
}

/** Runs the project's checks on the version as it would be published: a clean copy, without the folder's unsaved edits. */
export function checkVersion(threads: ThreadManager, project: Project): Promise<void> {
  mustBeLocal(project);
  if (threads.halted) throw new HaltedError("all agents are stopped: resume Garry first");
  const { gate, gateSandbox } = threads.store.settings(project.id);
  if (!gate) throw new LocalError("this project has no checks set", 409);
  if (checking.has(project.id)) throw new LocalError("the checks are running", 409);
  const { sha } = version(project);
  const copy = join(threads.store.root, "worktrees", `check-${project.id}`);
  const clear = () => {
    try {
      git(project.path, ["worktree", "remove", "--force", copy]);
    } catch {
      // not there
    }
  };
  clear();
  git(project.path, ["worktree", "add", "--detach", copy, sha]);
  checking.add(project.id);
  const first = git(project.path, ["rev-list", "--max-parents=0", "HEAD"]).trim().split("\n")[0];
  return runGate({ cwd: copy, command: gate, baseSha: first, sandbox: gateSandbox, ...gateAccess(project.path) })
    .done.then(({ ok, output, seconds }) => {
      if (threads.store.project(project.id)?.local) threads.store.updateProject(project.id, { check: { sha, command: gate, ok, output, seconds } });
    })
    .finally(() => {
      checking.delete(project.id);
      clear();
    });
}

/** Refuses a repository that holds something this project does not have: nothing there is ever overwritten. */
function mustBeFree(project: Project, token: string, slug: string, sha: string): void {
  let refs: string;
  try {
    refs = git(project.path, [...gitAuthArgs(token), "ls-remote", `https://github.com/${slug}.git`]);
  } catch (e) {
    throw new LocalError(`could not read ${slug} on GitHub: ${gitSaid(e)}`, 409);
  }
  const foreign = refs
    .split("\n")
    .filter(Boolean)
    .some((l) => !isAncestor(project.path, l.split("\t")[0], sha));
  if (foreign)
    throw new LocalError(
      `${slug} already has commits of its own. Pick an empty repository (made without a README, a license or a .gitignore), or let Garry create one.`,
      409,
    );
}

export async function publishProject(
  threads: ThreadManager,
  project: Project,
  token: string | undefined,
  req: PublishRequest,
): Promise<{ url: string; repo: string; branch: string; sha: string }> {
  mustBeLocal(project);
  const settings = threads.store.settings(project.id);
  if (settings.push === "never") throw new PushError("pushing is turned off for this project (its settings)", 403);
  const { branch, sha } = version(project);
  if (!req.confirmed) throw new PushError("publishing needs your yes", 428);
  if (req.sha !== sha) throw new LocalError("the project changed since you looked at it: look at the new version first", 409);
  if (settings.gate && !req.ignoreChecks) {
    const c = project.check?.sha === sha && project.check.command === settings.gate ? project.check : null;
    if (!c?.ok) throw new GateError(c ? "the checks are red on this version" : "the checks did not run on this version yet");
  }
  if (!token) throw new LocalError("connect GitHub first (Settings, GitHub)");

  const origin = remoteSlug(project.path);
  let slug = origin ? `${origin.owner}/${origin.name}` : null;
  if (req.repo) {
    const asked = /^(?:https:\/\/github\.com\/|git@github\.com:)?([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(req.repo.trim())?.[1];
    if (!asked || /\/\.{1,2}$/.test(asked)) throw new LocalError("repository: owner/name on GitHub");
    if (slug && slug.toLowerCase() !== asked.toLowerCase()) throw new LocalError(`this project's origin is already ${slug}`, 409);
    slug = asked;
  }
  if (slug) {
    const [owner, name] = slug.split("/");
    try {
      await new GitHub(token).defaultBranch(owner, name);
    } catch {
      throw new LocalError(`${slug} is not there on GitHub, or the token may not see it`, 404);
    }
    mustBeFree(project, token, slug, sha);
    if (!origin) git(project.path, ["remote", "add", "origin", `https://github.com/${slug}.git`]);
  } else {
    if (!req.create) throw new LocalError("say where to publish: a new repository or an empty one of yours");
    const made = await createRepo(project, token, { ...req.create, push: false });
    slug = `${made.owner}/${made.name}`;
  }

  try {
    // the version that was looked at, whatever was committed since; never forced
    git(project.path, [...gitAuthArgs(token), "push", "origin", `${sha}:refs/heads/${branch}`]);
  } catch (e) {
    throw new LocalError(`${slug} is set as origin, but the push failed: ${gitSaid(e)}. Nothing is lost: publish again.`, 409);
  }
  try {
    git(project.path, ["branch", `--set-upstream-to=origin/${branch}`, branch]);
  } catch {
    // published all the same
  }
  threads.store.updateProject(project.id, { local: undefined, check: undefined });
  return { url: `https://github.com/${slug}`, repo: slug, branch, sha };
}
