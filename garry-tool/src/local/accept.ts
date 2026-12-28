import { ConflictError, LocalError } from "./errors.js";
import { GateError } from "../threads/errors.js";
import { redGate } from "../threads/gate.js";
import { asAuthor, currentBranch, git, gitSaid, isAncestor } from "../threads/git.js";
import type { ThreadManager } from "../threads/manager.js";
import type { Project, Thread } from "../threads/store.js";

/**
 * Accepting work in a project that is not published: its commits go onto the project's own
 * branch, in its folder on this computer, so the next job builds on them. Nothing is pushed.
 */

/** Everything accepting needs in place; throws in words a person can act on. */
function ready(threads: ThreadManager, id: string): { t: Thread; project: Project; branch: string; head: string } {
  const t = threads.store.get(id);
  if (!t) throw new LocalError("no such work", 404);
  const project = threads.store.project(t.projectId);
  if (!project) throw new LocalError("no such project", 404);
  if (!project.local) throw new LocalError("this project is on GitHub: open a pull request instead", 409);
  if (sharing(threads, t).some((x) => threads.isRunning(x.id))) throw new LocalError("wait for the agent to finish", 409);
  const branch = currentBranch(project.path);
  if (!branch) throw new LocalError(`${project.path} is not on a branch: check one out first`, 409);
  if (git(t.worktree, ["status", "--porcelain"]).trim()) throw new LocalError("commit the changes first", 409);
  return { t, project, branch, head: git(project.path, ["rev-parse", "HEAD"]).trim() };
}

/** Every agent that works in the same copy (a reviewer, the steps of a chain). */
const sharing = (threads: ThreadManager, t: Thread) => threads.store.threads(t.projectId).filter((x) => x.worktree === t.worktree);

/** Brings what was accepted meanwhile into the work's own copy. With conflicts it stops there, the files marked. */
function mergeInto(t: Thread, branch: string, head: string): string[] {
  try {
    git(t.worktree, [...asAuthor(t.worktree), "merge", "--no-edit", "-m", `Merge ${branch} into ${t.branch}`, head]);
    return [];
  } catch (e) {
    const files = git(t.worktree, ["-c", "core.quotepath=off", "diff", "--name-only", "--diff-filter=U"]).split("\n").filter(Boolean);
    if (files.length) return files;
    abort(t);
    throw new LocalError(`git could not bring in ${branch}: ${gitSaid(e)}`, 409);
  }
}

function abort(t: Thread): void {
  try {
    git(t.worktree, ["merge", "--abort"]);
  } catch {
    // nothing was being merged
  }
}

/** The work's changes are counted from here on against what is accepted now. */
function rebase(threads: ThreadManager, t: Thread, head: string): void {
  for (const x of sharing(threads, t)) threads.store.save({ ...x, baseSha: head });
}

export function acceptWork(threads: ThreadManager, id: string, ignoreChecks = false): Thread {
  const { t, project, branch, head } = ready(threads, id);
  if (!ignoreChecks && redGate(threads.store.events(t.id))) throw new GateError("the checks are red: let the agent fix them, or accept anyway");
  if (isAncestor(t.worktree, "HEAD", head)) throw new LocalError("there is nothing new to accept", 409);
  if (!isAncestor(t.worktree, head, "HEAD")) {
    const files = mergeInto(t, branch, head);
    if (files.length) {
      abort(t);
      throw new ConflictError(files);
    }
    rebase(threads, t, head);
  }
  const sha = git(t.worktree, ["rev-parse", "HEAD"]).trim();
  try {
    // only ever forward, and git itself refuses to run over the person's own unsaved edits
    git(project.path, ["merge", "--ff-only", sha]);
  } catch (e) {
    throw new LocalError(`git could not update ${branch} in ${project.path}: ${gitSaid(e)}`, 409);
  }
  for (const x of sharing(threads, t)) if (x.commit) threads.store.save({ ...x, accepted: sha });
  threads.record(id, { type: "git", action: "accept", detail: branch, at: new Date().toISOString() });
  return threads.store.get(id)!;
}

const RESOLVE = (branch: string, files: string[]) =>
  `Other work was accepted into ${branch} while you worked, and both change the same lines. It is merged into your copy, with conflict markers left in:\n${files.map((f) => `- ${f}`).join("\n")}\n\nEdit these files so that both changes do what they were made for, and remove every conflict marker (<<<<<<<, =======, >>>>>>>). Do not drop the other work, and do not run git. Then say how you settled each one.`;

/** Leaves the conflict in the work's own copy and asks its agent to settle it; the person reviews and commits the result. */
export function resolveConflicts(threads: ThreadManager, id: string): Thread {
  const { t, branch, head } = ready(threads, id);
  if (isAncestor(t.worktree, head, "HEAD")) throw new LocalError("there is no conflict to resolve", 409);
  const files = mergeInto(t, branch, head);
  if (!files.length) {
    rebase(threads, t, head);
    return threads.store.get(id)!;
  }
  const before = sharing(threads, t);
  for (const x of before) threads.store.save({ ...x, baseSha: head, commit: undefined, accepted: undefined });
  try {
    threads.send(id, RESOLVE(branch, files));
  } catch (e) {
    // stopped agents or a spent budget: as if it was never asked
    abort(t);
    for (const x of before) threads.store.save(x);
    throw e;
  }
  return threads.store.get(id)!;
}
