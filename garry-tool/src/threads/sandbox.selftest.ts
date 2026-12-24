/**
 * The project's checks run the project's own code, which an agent has just changed. A sandbox
 * keeps secrets, and the network, away from them. Run with: pnpm -C garry-tool test:sandbox
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { GateOptions } from "./gate.js";

const home = mkdtempSync(join(tmpdir(), "garry-sandbox-"));
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("./testdata/fake-claude.mjs", import.meta.url));
process.env.DEPLOY_PASSWORD = "hunter2";
process.env.STRIPE_API_KEY = "sk_live_x";
process.env.ANTHROPIC_API_KEY = "sk-ant-x";
process.env.CLAUDE_CODE_OAUTH_TOKEN = "the-plan";
process.env.GH_TOKEN = "ghp_x";
process.env.PLAIN_SETTING = "kept";

const { runGate, canIsolate } = await import("./gate.js");
const { applySettings, DEFAULT_SETTINGS } = await import("./settings.js");
const { ThreadManager } = await import("./manager.js");
const { ThreadStore } = await import("./store.js");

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
const throws = (f: () => unknown) => {
  try {
    f();
    return false;
  } catch {
    return true;
  }
};

const cwd = join(home, "work");
mkdirSync(cwd);
const SHOW =
  'echo "pw=$DEPLOY_PASSWORD stripe=$STRIPE_API_KEY ant=$ANTHROPIC_API_KEY plan=$CLAUDE_CODE_OAUTH_TOKEN gh=$GH_TOKEN plain=$PLAIN_SETTING base=$GARRY_BASE"';
const check = (command: string, sandbox?: GateOptions["sandbox"]) => runGate({ cwd, command, baseSha: "abc", sandbox }).done;

// --- the setting ---
expect("the sandbox is off until a repository asks", DEFAULT_SETTINGS.gateSandbox === "off");
expect(
  "it is off, secrets or network",
  applySettings(DEFAULT_SETTINGS, { gateSandbox: "secrets" }).gateSandbox === "secrets" &&
    applySettings(DEFAULT_SETTINGS, { gateSandbox: "network" }).gateSandbox === "network" &&
    throws(() => applySettings(DEFAULT_SETTINGS, { gateSandbox: "jail" })),
);

// --- as before ---
const open = await check(SHOW);
expect("off: Garry's and GitHub's tokens are kept away, as before", open.ok && /gh= /.test(open.output), open.output);
expect("off: the rest of the environment reaches the checks, as before", /pw=hunter2/.test(open.output) && /plain=kept/.test(open.output), open.output);

// --- secrets ---
const clean = await check(SHOW, "secrets");
expect(
  "secrets: no password, key or token reaches the checks, not Claude's either",
  clean.ok && /pw= stripe= ant= plan= gh= /.test(clean.output),
  clean.output,
);
expect("secrets: what is not a secret still does", /plain=kept base=abc/.test(clean.output), clean.output);

// --- network ---
// a listener on this machine: reachable from a check, unless the check has no network
const { createServer } = await import("node:http");
const srv = createServer((_, res) => res.end("reached"));
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
const port = (srv.address() as { port: number }).port;
const FETCH = `node -e "fetch('http://127.0.0.1:${port}').then(r=>r.text()).then(t=>{console.log(t)},()=>{console.log('no network');process.exit(3)})"`;
expect("without the sandbox a check reaches the network", /reached/.test((await check(FETCH)).output));
const cut = await check(FETCH, "network");
if (canIsolate()) {
  expect("network: a check cannot reach the network", !cut.ok && /no network/.test(cut.output), cut.output);
  const still = await check(`${SHOW} && echo hello > made.txt && cat made.txt`, "network");
  expect("network: it still runs, writes in its folder, and has no secrets", still.ok && /hello/.test(still.output) && /pw= /.test(still.output), still.output);
} else {
  // where this computer cannot cut the network off, the checks do not run open instead
  expect(
    "network: where it cannot be cut off, the checks are red and say why",
    !cut.ok && /could not be cut off from the network/.test(cut.output),
    cut.output,
  );
  expect("and the check itself never ran", !/reached/.test(cut.output));
}
srv.close();

// --- Build passes the repository's setting on ---
const repo = join(home, "shop");
mkdirSync(repo);
const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, stdio: "pipe" });
git("init", "-q", "-b", "main");
git("config", "user.email", "t@example.com");
git("config", "user.name", "T");
writeFileSync(join(repo, "README.md"), "shop\n");
git("add", "-A");
git("commit", "-qm", "init");
const store = new ThreadStore();
const project = store.addProject(repo);
store.saveSettings(project.id, { gate: "true", gateSandbox: "secrets" });
const seen: GateOptions[] = [];
const threads = new ThreadManager(store, {
  gate: (o) => {
    seen.push(o);
    return runGate(o);
  },
});
const t = threads.create(project.id, "add a line");
await until(() => seen.length > 0 && !threads.isRunning(t.id));
expect("the checks after an agent's turn run in the repository's sandbox", seen[0]?.sandbox === "secrets", JSON.stringify(seen[0]));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
