import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Git in a thread's worktree. Arguments are passed as an array, never through a shell. */
export function git(cwd: string, args: string[], input?: string): string {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    // the message repeats the command, and a push carries the token in it
    if (e instanceof Error) e.message = e.message.replace(/AUTHORIZATION: basic \S+/gi, "AUTHORIZATION: ***");
    throw e;
  }
}

/** What git itself said when a command failed, without the command. */
export function gitSaid(e: unknown): string {
  const said = String((e as { stderr?: unknown }).stderr ?? "").trim() || String((e as { stdout?: unknown }).stdout ?? "").trim();
  return said.slice(0, 600) || String((e as Error).message ?? e);
}

/** The branch checked out in a folder; empty when it is on none. */
export function currentBranch(path: string): string {
  try {
    return git(path, ["symbolic-ref", "--short", "HEAD"]).trim();
  } catch {
    return "";
  }
}

export function isAncestor(cwd: string, older: string, newer: string): boolean {
  try {
    git(cwd, ["merge-base", "--is-ancestor", older, newer]);
    return true;
  } catch {
    return false;
  }
}

/** A merge with conflicts is waiting for its commit. */
export function merging(cwd: string): boolean {
  try {
    git(cwd, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]);
    return true;
  } catch {
    return false;
  }
}

/** Files of a waiting merge that still have conflict markers in them. */
export function markersLeft(cwd: string): string[] {
  return git(cwd, ["-c", "core.quotepath=off", "diff", "--name-only", "--diff-filter=d", "HEAD"])
    .split("\n")
    .filter((f) => f && existsSync(join(cwd, f)) && /^(<{7}|>{7}) /m.test(readFileSync(join(cwd, f), "utf8")));
}

/** git -c options that name an author when the person has not set one. */
export function asAuthor(cwd: string): string[] {
  try {
    if (git(cwd, ["config", "user.name"]).trim()) return [];
  } catch {
    // not set
  }
  return ["-c", "user.name=Garry", "-c", "user.email=garry@localhost"];
}

/** A new branch and worktree for a thread, from the project's current HEAD. */
export function addWorktree(repo: string, worktree: string, branch: string): string {
  const base = git(repo, ["rev-parse", "HEAD"]).trim();
  git(repo, ["worktree", "add", "-b", branch, worktree, base]);
  return base;
}

export function removeWorktree(repo: string, worktree: string, branch: string): void {
  try {
    git(repo, ["worktree", "remove", "--force", worktree]);
  } catch {
    // already gone
  }
  try {
    git(repo, ["branch", "-D", branch]);
  } catch {
    // the branch may be checked out elsewhere or already deleted
  }
}

export interface FileChange {
  path: string;
  status: "added" | "modified" | "deleted";
  additions: number;
  deletions: number;
}

export interface Diff {
  files: FileChange[];
  patch: string;
  /** changes not committed yet (the diff itself also shows committed ones) */
  uncommitted: boolean;
}

/** Everything the thread changed since its base: committed, staged, unstaged and new files. */
export function diff(worktree: string, base: string): Diff {
  // mark new files so they show up in the diff without staging their content
  git(worktree, ["add", "--intent-to-add", "--all"]);
  const args = ["-c", "core.quotepath=off", "diff", "--no-color", "--no-renames", base];
  const patch = git(worktree, args);
  const kinds: Record<string, FileChange["status"]> = { A: "added", M: "modified", D: "deleted" };
  const status = new Map(
    git(worktree, [...args, "--name-status"])
      .split("\n")
      .filter(Boolean)
      .map((l) => [l.slice(l.indexOf("\t") + 1), kinds[l[0]] ?? "modified"] as const),
  );
  const files = git(worktree, [...args, "--numstat"])
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [a, d, path] = l.split("\t");
      return { path, status: status.get(path) ?? "modified", additions: Number(a) || 0, deletions: Number(d) || 0 };
    });
  const uncommitted = git(worktree, ["status", "--porcelain"]).trim().length > 0;
  return { files, patch, uncommitted };
}

/**
 * Commits everything in the worktree; the author is the user's git identity,
 * or Garry's. check may refuse what is staged (it is unstaged again).
 */
export function commitAll(worktree: string, message: string, check?: () => void): string {
  git(worktree, ["add", "--all"]);
  try {
    check?.();
  } catch (e) {
    // by path: a plain reset would forget a merge that waits for this commit
    git(worktree, ["reset", "-q", "--", "."]);
    throw e;
  }
  git(worktree, [...asAuthor(worktree), "commit", "-m", message]);
  return git(worktree, ["rev-parse", "HEAD"]).trim();
}

export function remoteSlug(repo: string): { owner: string; name: string } | null {
  try {
    // the url as configured (get-url would apply insteadOf rewrites)
    const url = git(repo, ["config", "--get", "remote.origin.url"]).trim();
    const m = /github\.com[:/]([^/]+)\/([^/.]+?)(?:\.git)?$/.exec(url);
    return m ? { owner: m[1], name: m[2] } : null;
  } catch {
    return null;
  }
}
