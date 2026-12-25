/**
 * Adding a folder on this computer as a repository, and taking one off Garry's list.
 * Taking it off never touches the folder. Run with: pnpm -C garry-tool test:repos
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";

const home = mkdtempSync(join(tmpdir(), "garry-repos-"));
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.HOME = home;
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("./testdata/fake-claude.mjs", import.meta.url));

const { ThreadManager } = await import("./manager.js");
const { ThreadStore } = await import("./store.js");
const { createGarryServer } = await import("../server/server.js");

let failed = 0;
const expect = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  if (!ok) failed++;
};
const until = async (f: () => boolean, ms = 15_000) => {
  const end = Date.now() + ms;
  while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  return f();
};
const repo = (name: string) => {
  const dir = join(home, name);
  mkdirSync(dir);
  const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "T");
  writeFileSync(join(dir, "README.md"), `${name}\n`);
  git("add", "-A");
  git("commit", "-qm", "init");
  return dir;
};
const shop = repo("shop");
repo("blog");
mkdirSync(join(home, "notes"));

const store = new ThreadStore();
const threads = new ThreadManager(store);
const srv = createGarryServer({ registry: join(home, "none"), skills: join(home, "none"), routing: join(home, "none"), threads });
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const listed = async () => ((await call("GET", "/api/projects")).body.projects as { id: string; name: string; path: string }[]).map((p) => p.name);

// --- adding a folder ---
const added = await call("POST", "/api/projects", { path: shop });
const shopId = String(added.body.id);
expect("a folder that is a git repository is added", added.status === 200 && added.body.name === "shop" && (await listed()).join() === "shop");
const tilde = await call("POST", "/api/projects", { path: "~/blog" });
expect("a path may start with ~, as people type it", tilde.status === 200 && tilde.body.path === join(home, "blog"), JSON.stringify(tilde.body));
const blogId = String(tilde.body.id);
const notGit = await call("POST", "/api/projects", { path: join(home, "notes") });
expect(
  "a folder that is not a git repository is refused, in words",
  notGit.status === 400 && /not a git repository/.test(String(notGit.body.error)),
  JSON.stringify(notGit.body),
);
const missing = await call("POST", "/api/projects", { path: join(home, "nowhere") });
expect("so is a folder that does not exist", missing.status === 400 && /no such folder/.test(String(missing.body.error)), JSON.stringify(missing.body));
expect("and an empty path", (await call("POST", "/api/projects", { path: "  " })).status === 400);

// --- work in it ---
const t = threads.create(shopId, "SLOW add a line");
await until(() => threads.isRunning(t.id));
const busy = await call("DELETE", `/api/projects/${shopId}`);
expect("a repository an agent is working in is not removed", busy.status === 409 && /working/.test(String(busy.body.error)), JSON.stringify(busy.body));
threads.stop(t.id);
await until(() => !threads.isRunning(t.id));

// --- taking it off the list ---
const gone = await call("DELETE", `/api/projects/${shopId}`);
expect("a repository is taken off the list, and Garry says how much work it set aside", gone.status === 200 && gone.body.jobs === 1, JSON.stringify(gone.body));
expect("it is no longer listed", (await listed()).join() === "blog");
expect("its work is no longer listed either", ((await call("GET", "/api/threads")).body.threads as unknown[]).length === 0);
expect("the folder is untouched", existsSync(join(shop, ".git")) && readFileSync(join(shop, "README.md"), "utf8") === "shop\n");
expect(
  "the work's own copy and its branch are kept",
  existsSync(t.worktree) && execFileSync("git", ["branch", "--list", t.branch], { cwd: shop }).toString().includes(t.branch),
);
expect("no new work starts in it", (await call("POST", "/api/threads", { projectId: shopId, prompt: "more" })).status >= 400);
expect("removing it twice is a 404", (await call("DELETE", `/api/projects/${shopId}`)).status === 404);

// --- adding it again ---
const back = await call("POST", "/api/projects", { path: shop });
expect(
  "added again, it is the same repository with its work",
  back.body.id === shopId && ((await call("GET", "/api/threads")).body.threads as { id: string }[]).some((x) => x.id === t.id),
);

// --- from the command line ---
const cli = (...a: string[]) =>
  execFileSync("npx", ["tsx", fileURLToPath(new URL("../cli.ts", import.meta.url)), ...a], { env: process.env, stdio: "pipe" }).toString();
const out = cli("repos", "remove", "blog");
expect("garry repos remove takes a name or an id", /blog/.test(out) && /stays/.test(out) && !(await listed()).includes("blog"), out);
expect("and the folder stays there too", existsSync(join(home, "blog", ".git")));
void blogId;

srv.closeAllConnections?.();
await new Promise<void>((r) => srv.close(() => r()));
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
