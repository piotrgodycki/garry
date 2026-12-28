/**
 * A project made on this computer: started from scratch, work accepted onto its own branch, and
 * published on a person's yes, with a stand-in for Claude Code and for GitHub.
 * Run with: pnpm -C garry-tool test:local
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { Project, Thread } from "../threads/store.js";
import type { PublishPreview } from "./publish.js";

const home = mkdtempSync(join(tmpdir(), "garry-local-"));
process.env.HOME = home;
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
const token = "ghp_" + "d".repeat(36);
process.env.GARRY_GITHUB_TOKEN = token;
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("../threads/testdata/fake-claude.mjs", import.meta.url));
const remotes = join(home, "remotes");
// GitHub's urls lead to bare repositories here
writeFileSync(
  join(home, ".gitconfig"),
  `[user]\n\tname = t\n\temail = t@example.com\n[init]\n\tdefaultBranch = main\n[url "file://${remotes}/"]\n\tinsteadOf = https://github.com/\n`,
);

const made: string[] = [];
const github = createServer((req, res) => {
  const send = (code: number, body: unknown) => (res.writeHead(code, { "content-type": "application/json" }), res.end(JSON.stringify(body)));
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    if (req.url === "/user") return send(200, { login: "octo" });
    if (req.method === "POST" && req.url === "/user/repos") {
      const { name } = JSON.parse(raw) as { name: string };
      made.push(name);
      bareRepo(name);
      return send(201, { name, html_url: `https://github.com/octo/${name}`, owner: { login: "octo" } });
    }
    const repo = /^\/repos\/octo\/([^/]+)$/.exec(req.url ?? "")?.[1];
    if (repo && existsSync(join(remotes, "octo", `${repo}.git`))) return send(200, { default_branch: "main" });
    send(404, {});
  });
});
const bareRepo = (name: string) => execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(remotes, "octo", `${name}.git`)]);
await new Promise<void>((r) => github.listen(0, "127.0.0.1", r));
process.env.GARRY_GITHUB_API = `http://127.0.0.1:${(github.address() as AddressInfo).port}`;

const { ThreadManager } = await import("../threads/manager.js");
const { ThreadStore } = await import("../threads/store.js");
const { git } = await import("../threads/git.js");
const { Teams } = await import("../garry/teams.js");
const { createGarryServer } = await import("../server/server.js");
const { PROJECT_KINDS } = await import("./kinds.js");

let failed = 0;
const expect = (name: string, ok: boolean, detail: unknown = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};
const until = async (f: () => boolean | Promise<boolean>, ms = 15_000) => {
  const end = Date.now() + ms;
  while (!(await f()) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
};
const store = new ThreadStore();
const threads = new ThreadManager(store);
const srv = createGarryServer({ registry: join(home, "none"), skills: join(home, "none"), routing: join(home, "none"), threads });
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
type Answer = { error?: string; conflicts?: string[] };
const call = async <T>(method: string, path: string, body?: unknown) => {
  const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: (await res.json()) as T & Answer };
};
const start = (body: unknown) => call<{ project: Project; job: string }>("POST", "/api/projects/new", body);
const post = <T>(path: string, body: unknown = {}) => call<T>("POST", path, body);
/** One job, done and committed; what it wrote is replaced when the test says with what. */
const job = async (projectId: string, prompt: string, files?: Record<string, string>) => {
  const t = threads.create(projectId, prompt);
  await until(() => !threads.isRunning(t.id));
  if (files) {
    execFileSync("rm", ["-f", join(t.worktree, "NOTES.md")]);
    for (const [f, text] of Object.entries(files)) writeFileSync(join(t.worktree, f), text);
  }
  return threads.commit(t.id, prompt);
};

// --- a project from scratch ---
const shop = await start({ name: "Żółty Sklep", kind: "fullstack", extras: ["database"], about: "A shop with a basket." });
const p = shop.body.project;
expect("a new project is a folder named after it, outside Garry's own", shop.status === 200 && p.path === join(home, "Garry", "zolty-sklep"), shop.body);
expect(
  "with its own history on main, nothing left to commit, and no remote",
  git(p.path, ["log", "--format=%s"]).trim() === "Start Żółty Sklep" &&
    git(p.path, ["status", "--porcelain"]) === "" &&
    git(p.path, ["remote"]) === "" &&
    git(p.path, ["branch", "--show-current"]).trim() === "main",
);
const agents = readFileSync(join(p.path, "AGENTS.md"), "utf8");
expect(
  "its kind decides the structure agents are given",
  agents.includes("`apps/api`") && agents.includes("A shop with a basket.") && agents.includes("PostgreSQL"),
  agents,
);
expect("Claude Code finds it from CLAUDE.md", readFileSync(join(p.path, "CLAUDE.md"), "utf8").trim() === "@AGENTS.md");
expect("the job it proposes is about this project", shop.body.job.includes("A shop with a basket.") && shop.body.job.includes("AGENTS.md"));
expect(".env is ignored from the first commit", readFileSync(join(p.path, ".gitignore"), "utf8").split("\n").includes(".env"));
expect("the same name again never writes into the folder", (await start({ name: "Żółty Sklep" })).status === 409);
expect(
  "a kind, a stack or an extra that does not exist is refused",
  (await start({ name: "a", kind: "x" })).status === 400 &&
    (await start({ name: "a", kind: "api", stack: "x" })).status === 400 &&
    (await start({ name: "a", kind: "tool", extras: ["database"] })).status === 400,
);
expect("so is a name with nothing in it", (await start({ name: " !! " })).status === 400 && !existsSync(join(home, "Garry", "a")));
for (const k of PROJECT_KINDS) {
  const r = await start({ name: `kind ${k.id}`, kind: k.id, extras: k.extras });
  if (r.status !== 200) expect(`a ${k.id} project starts`, false, r.body);
}

// --- accepting work ---
const one = await job(p.id, "first", { "a.txt": "one\n" });
expect("before it is accepted, the project does not have it", !existsSync(join(p.path, "a.txt")));
const ok = await post<Thread>(`/api/threads/${one.id}/accept`);
expect(
  "accepted work is in the project's folder, on its branch",
  ok.status === 200 &&
    !!ok.body.accepted &&
    readFileSync(join(p.path, "a.txt"), "utf8") === "one\n" &&
    git(p.path, ["branch", "--show-current"]).trim() === "main",
  ok.body,
);
expect("nothing was sent to GitHub", made.length === 0 && git(p.path, ["remote"]) === "");
expect("accepting it twice says there is nothing new", (await post(`/api/threads/${one.id}/accept`)).status === 409);
const two = await job(p.id, "second", { "b.txt": "two\n" });
expect("the next job builds on it", existsSync(join(two.worktree, "a.txt")));

// two jobs at once, on different files
const three = await job(p.id, "third", { "c.txt": "three\n" });
await post(`/api/threads/${two.id}/accept`);
const both = await post<Thread>(`/api/threads/${three.id}/accept`);
expect("work done side by side is joined", both.status === 200 && existsSync(join(p.path, "b.txt")) && existsSync(join(p.path, "c.txt")), both.body);
expect(
  "and its own changes still show as its own",
  threads
    .diff(three.id)
    .files.map((f) => f.path)
    .join() === "c.txt",
  threads.diff(three.id).files,
);

// two jobs at once, on the same lines
const left = await job(p.id, "left", { "a.txt": "left\n" });
const right = await job(p.id, "right", { "a.txt": "right\n" });
await post(`/api/threads/${left.id}/accept`);
const clash = await post(`/api/threads/${right.id}/accept`);
expect("a conflict is refused and names the file", clash.status === 409 && clash.body.conflicts?.join() === "a.txt", clash.body);
expect(
  "and leaves both copies as they were",
  git(right.worktree, ["status", "--porcelain"]) === "" && readFileSync(join(p.path, "a.txt"), "utf8") === "left\n",
);
threads.haltAll();
expect(
  "with all agents stopped, the conflict is not handed over, and nothing changes",
  (await post(`/api/threads/${right.id}/resolve`)).status === 423 && git(right.worktree, ["status", "--porcelain"]) === "" && !!store.get(right.id)!.commit,
);
threads.resume();
const handed = await post<Thread>(`/api/threads/${right.id}/resolve`);
await until(() => !threads.isRunning(right.id));
expect(
  "the agent is given the conflict, in its own copy",
  handed.status === 200 && /<<<<<<< /.test(readFileSync(join(right.worktree, "a.txt"), "utf8")) && !store.get(right.id)!.commit,
  handed.body,
);
threads.diff(right.id);
const early = await post(`/api/threads/${right.id}/commit`, { message: "x" });
expect("with markers left in a file it cannot be committed", early.status === 409 && /conflict markers/.test(early.body.error ?? ""), early.body);
writeFileSync(join(right.worktree, "a.txt"), "left and right\n");
const settled = await post<Thread>(`/api/threads/${right.id}/commit`, { message: "Settle it" });
expect(
  "settled, it is committed as a merge",
  settled.status === 200 && git(right.worktree, ["log", "-1", "--format=%P"]).trim().split(" ").length === 2,
  settled.body,
);
expect("and accepted", (await post(`/api/threads/${right.id}/accept`)).status === 200 && readFileSync(join(p.path, "a.txt"), "utf8") === "left and right\n");

// the person's own unsaved edits
const over = await job(p.id, "over", { "a.txt": "agent\n" });
writeFileSync(join(p.path, "a.txt"), "mine, not saved\n");
const mine = await post(`/api/threads/${over.id}/accept`);
expect(
  "a person's own unsaved edits are never run over",
  mine.status === 409 && readFileSync(join(p.path, "a.txt"), "utf8") === "mine, not saved\n",
  mine.body,
);
git(p.path, ["checkout", "-q", "--", "a.txt"]);

// red checks
store.saveSettings(p.id, { gate: "test ! -f bad.txt", gateRetries: 0 });
const redT = threads.create(p.id, "red");
await until(() => !threads.isRunning(redT.id));
threads.record(redT.id, { type: "gate", ok: false, output: "no", seconds: 0, at: "" });
threads.commit(redT.id, "red", true);
expect(
  "work with red checks needs a clear yes",
  (await post(`/api/threads/${redT.id}/accept`)).status === 412 && (await post(`/api/threads/${redT.id}/accept`, { ignoreChecks: true })).status === 200,
);

// --- Garry accepts by itself at level 2 ---
store.saveSettings(p.id, { autonomy: 2 });
const teams = new Teams(threads);
const pair = teams.startPair(p.id, "add a line");
await until(() => !!store.get(pair.writer)?.accepted);
const said = store.events(pair.writer).filter((e) => e.type === "auto");
expect(
  "at autonomy 2 approved work is committed and accepted, and nothing more",
  !!store.get(pair.writer)?.accepted && said.map((e) => e.type === "auto" && e.step).join() === "commit,accept" && made.length === 0,
  said,
);

// --- no way around publishing ---
const pr = await post(`/api/threads/${over.id}/pr`, { confirmed: true, create: { name: "x" } });
expect("no pull request before it is published", pr.status === 403 && made.length === 0, pr.body);
expect("and no repository by the side door", (await post(`/api/projects/${p.id}/github-repo`, {})).status === 409 && made.length === 0);

// --- publishing ---
const look = async (id = p.id) => (await call<PublishPreview>("GET", `/api/projects/${id}/publish`)).body;
const pv = await look();
expect(
  "the preview shows the version, where it would go and what is not in it",
  pv.branch === "main" &&
    pv.create?.name === "zolty-sklep" &&
    pv.waiting.some((w) => w.id === over.id) &&
    !pv.waiting.some((w) => w.id === one.id) &&
    pv.commits.length === pv.total,
  pv,
);
const publish = (body: unknown, id = p.id) => post<{ repo: string; sha: string }>(`/api/projects/${id}/publish`, body);
const yes = { confirmed: true, sha: pv.sha, create: { name: "sklep" } };
expect("without a yes nothing is published", (await publish({ ...yes, confirmed: false })).status === 428 && made.length === 0);
expect("nor before the checks ran on this version", (await publish(yes)).status === 412 && made.length === 0);
await post(`/api/projects/${p.id}/publish/check`);
await until(async () => !(await look()).checking);
const checked = await look();
expect(
  "the checks run on the version, in a copy that is gone afterwards",
  checked.check?.ok === true && !existsSync(join(store.root, "worktrees", `check-${p.id}`)),
  checked.check,
);
store.saveSettings(p.id, { gate: "false" });
expect("a result of other checks does not count", (await look()).check === null);
await post(`/api/projects/${p.id}/publish/check`);
await until(async () => !(await look()).checking);
expect("red checks keep it here", (await look()).check?.ok === false && (await publish(yes)).status === 412 && made.length === 0);
store.saveSettings(p.id, { gate: "", push: "never" });
expect("so does a project that never pushes", (await publish(yes)).status === 403 && made.length === 0);
store.saveSettings(p.id, { push: "ask" });
expect("a version the person did not look at is not published", (await publish({ ...yes, sha: "0".repeat(40) })).status === 409 && made.length === 0);
const out = await publish(yes);
const remote = join(remotes, "octo", "sklep.git");
expect(
  "with a yes, exactly that version is on main, in a repository Garry made",
  out.status === 200 && made.join() === "sklep" && git(remote, ["rev-parse", "main"]).trim() === pv.sha,
  out.body,
);
expect("the work's own branches stay here", git(remote, ["branch", "--format=%(refname:short)"]).trim() === "main");
expect(
  "no token is written into the repository",
  !readFileSync(join(p.path, ".git", "config"), "utf8").includes("AUTHORIZATION") && !readFileSync(join(p.path, ".git", "config"), "utf8").includes(token),
);
expect(
  "from here on it takes pull requests, not accepting",
  !store.project(p.id)!.local && (await post(`/api/threads/${over.id}/accept`)).status === 409 && (await publish(yes)).status === 409,
);

// --- into a repository the person made ---
const mk = async (name: string) => (await start({ name })).body.project;
const blog = await mk("blog");
const at = (await look(blog.id)).sha;
const into = (repo: string) => publish({ confirmed: true, sha: at, repo }, blog.id);
expect("a repository that is not there is a 404", (await into("octo/nowhere")).status === 404);
expect("what is not owner/name is refused", (await into("--upload-pack=x/y")).status === 400 && (await into("octo/..")).status === 400);
bareRepo("full");
const other = join(home, "other");
mkdirSync(other);
git(other, ["init", "-q"]);
git(other, ["commit", "-qm", "theirs", "--allow-empty"]);
git(other, ["push", "-q", join(remotes, "octo", "full.git"), "HEAD:refs/heads/main"]);
const theirs = git(other, ["rev-parse", "HEAD"]).trim();
const full = await into("octo/full");
expect(
  "one with commits of its own is refused and left alone, and origin is not set",
  full.status === 409 &&
    /empty/.test(full.body.error ?? "") &&
    git(join(remotes, "octo", "full.git"), ["rev-parse", "main"]).trim() === theirs &&
    git(blog.path, ["remote"]) === "",
  full.body,
);
bareRepo("blog");
// a push that fails keeps the project here, and can be tried again
const hook = join(remotes, "octo", "blog.git", "hooks", "pre-receive");
mkdirSync(join(hook, ".."), { recursive: true });
writeFileSync(hook, "#!/bin/sh\necho not today >&2\nexit 1\n", { mode: 0o755 });
const no = await into("https://github.com/octo/blog");
expect(
  "a push that fails says why, without the token, and the project stays here",
  no.status === 409 && /not today/.test(no.body.error ?? "") && !/basic [A-Za-z0-9]/.test(no.body.error ?? "") && store.project(blog.id)!.local === true,
  no.body,
);
execFileSync("rm", [hook]);
const again = await publish({ confirmed: true, sha: at }, blog.id);
expect(
  "trying again goes to the same repository",
  again.status === 200 && again.body.repo === "octo/blog" && git(join(remotes, "octo", "blog.git"), ["rev-parse", "main"]).trim() === at,
  again.body,
);

teams.close();
srv.closeAllConnections?.();
srv.close();
github.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
