/**
 * The test keys of a repository (.env.agents): the only keys its agents and checks get, what is
 * refused and warned about, and the other .env files kept from them.
 * With a stand-in for Claude Code. Run with: pnpm -C garry-tool test:agent-keys
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { GateOptions } from "./gate.js";

const home = mkdtempSync(join(tmpdir(), "garry-agent-keys-"));
const argsFile = join(home, "args.jsonl");
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("./testdata/fake-claude.mjs", import.meta.url));
process.env.GARRY_FAKE_ARGS = argsFile;
process.env.ANTHROPIC_API_KEY = "sk-ant-the-persons";
process.env.DEPLOY_PASSWORD = "hunter2";
process.env.PLAIN_SETTING = "kept";
// what Garry reads from its own .env: the name does not say that it is a secret
const garrys = join(home, "garrys");
mkdirSync(garrys);
writeFileSync(join(garrys, ".env"), "DATABASE_URL=postgres://me:pw@db/shop\nHTTPS_PROXY_NOTE=x\n");

const { loadEnv } = await import("../github/env.js");
loadEnv(garrys);
const { agentEnv, toolsFor } = await import("./agent.js");
const { agentKeys, agentKeysReport, envFiles, gateAccess, setUpAgentKeys } = await import("./agent-keys.js");
const { runGate, canHide, canIsolate } = await import("./gate.js");
const { ThreadManager } = await import("./manager.js");
const { ThreadStore } = await import("./store.js");
const { LiveDelegate } = await import("../orchestrate/live.js");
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
interface Started {
  env: string[];
  system: string;
  disallowed: string[];
}
const started = (): Started[] =>
  readFileSync(argsFile, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Started);

const repo = join(home, "shop");
mkdirSync(join(repo, "web"), { recursive: true });
const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, stdio: "pipe" }).toString();
git("init", "-q", "-b", "main");
git("config", "user.email", "t@example.com");
git("config", "user.name", "T");
writeFileSync(join(repo, "README.md"), "shop\n");
writeFileSync(join(repo, ".gitignore"), ".env\n.env.*");
git("add", "-A");
git("commit", "-qm", "init");
const keysFile = join(repo, ".env.agents");

// --- without the file nothing changes ---
expect("no file: no keys, and nothing to report", agentKeys(repo) === null && !agentKeysReport(repo).exists && !gateAccess(repo).keys);

// --- setting it up ---
setUpAgentKeys(repo);
expect("setting up makes the file and its example", existsSync(keysFile) && existsSync(join(repo, ".env.agents.example")));
git("add", "-A");
const staged = git("diff", "--cached", "--name-only").split("\n");
expect("Git takes the example and not the keys", staged.includes(".env.agents.example") && !staged.includes(".env.agents"), staged.join());
expect("a line without an end in .gitignore stays whole", readFileSync(join(repo, ".gitignore"), "utf8").startsWith(".env\n.env.*\n!.env.agents.example\n"));
writeFileSync(keysFile, "MINE=1\n");
const ignoreBefore = readFileSync(join(repo, ".gitignore"), "utf8");
setUpAgentKeys(repo);
expect("setting up again changes nothing", readFileSync(keysFile, "utf8") === "MINE=1\n" && readFileSync(join(repo, ".gitignore"), "utf8") === ignoreBefore);

// --- what is refused ---
writeFileSync(
  keysFile,
  [
    "STRIPE_API_KEY=sk_test_1234567890",
    "ANTHROPIC_API_KEY=sk-ant-x",
    "CLAUDE_CODE_USE_BEDROCK=1",
    "MY_AI=sk-ant-hidden-under-another-name",
    "GITHUB_TOKEN=ghp_x",
    "NODE_OPTIONS=--require ./x.js",
    "EMPTY_API_KEY=",
  ].join("\n"),
);
const own = agentKeys(repo)!;
expect("a test key is taken, an empty one is not", Object.keys(own.keys).join() === "STRIPE_API_KEY", Object.keys(own.keys).join());
expect(
  "an Anthropic key under any name, a GitHub token and what steers programs are refused",
  own.refused
    .map((r) => r.name)
    .sort()
    .join() === "ANTHROPIC_API_KEY,CLAUDE_CODE_USE_BEDROCK,GITHUB_TOKEN,MY_AI,NODE_OPTIONS",
  own.refused.map((r) => r.name).join(),
);

// --- the environment ---
const planEnv = agentEnv(process.env, true, own.keys);
expect("the plan pays: the file cannot bring an API key in", !planEnv.ANTHROPIC_API_KEY && planEnv.STRIPE_API_KEY === "sk_test_1234567890");
expect("the API chosen on purpose: the person's own key still passes", agentEnv(process.env, false, own.keys).ANTHROPIC_API_KEY === "sk-ant-the-persons");
expect("what Garry read from its own .env does not reach an agent", process.env.DATABASE_URL !== undefined && !("DATABASE_URL" in planEnv));
expect("the rest of the shell does", planEnv.PLAIN_SETTING === "kept");

// --- warnings ---
writeFileSync(join(repo, ".env"), "PAY=sk_shared_123456\nPORT=3000\nLOCAL=postgres://u:p@localhost/shop\n");
writeFileSync(join(repo, "web", ".env.local"), "X=from-web-secret\n");
writeFileSync(join(repo, "web", ".env.example"), "X=\n");
writeFileSync(
  keysFile,
  [
    "STRIPE_API_KEY=sk_live_abcdef",
    "PAY_SECRET=sk_shared_123456",
    "PORT=3000",
    "TEST_DATABASE_URL=postgres://u:p@localhost/shop",
    "ORDERS_URL=https://api.prod.example.com",
    "PRODUCT_API_KEY=product-test-1",
  ].join("\n"),
);
const report = agentKeysReport(repo);
const about = (name: string) => report.warnings.filter((w) => w.startsWith(`${name} `));
expect("a live key is warned about", /production/.test(about("STRIPE_API_KEY").join()), report.warnings.join(" | "));
expect("and a production address", /production/.test(about("ORDERS_URL").join()));
expect("a key that is also in .env is warned about, by file", about("PAY_SECRET").join().includes("same as in .env:"), report.warnings.join(" | "));
expect(
  "a port, a local database and a product are not",
  !about("PORT").length && !about("TEST_DATABASE_URL").length && !about("PRODUCT_API_KEY").length,
  report.warnings.join(" | "),
);
expect("the report never holds a value", !/sk_live|sk_shared|u:p@/.test(JSON.stringify(report)));
expect("nothing about Git when the file is ignored", !report.warnings.some((w) => /Git|gitignore/.test(w)));
writeFileSync(join(repo, ".gitignore"), ".env\n");
expect(
  "a file that is not ignored is warned about",
  agentKeysReport(repo).warnings.some((w) => /not in \.gitignore/.test(w)),
);
git("add", "-f", ".env.agents");
expect(
  "and a committed one",
  agentKeysReport(repo).warnings.some((w) => /committed to Git/.test(w)),
);
git("rm", "-q", "--cached", ".env.agents");
writeFileSync(join(repo, ".gitignore"), ignoreBefore);

// --- what an agent may read ---
const rules = toolsFor("reviewer", [], repo).disallowed;
expect(
  "an agent is refused .env files in its copy, in the repository and elsewhere",
  ["Read(.env)", "Read(.env.*)", "Read(//**/.env)", `Read(/${repo}/**/.env.*)`].every((r) => rules.includes(r)),
  rules.join(","),
);
expect("the examples stay readable", rules.indexOf("Read(!.env.example)") > rules.indexOf("Read(.env.*)"));

// --- the checks ---
writeFileSync(keysFile, "STRIPE_API_KEY=sk_test_1\n");
const files = envFiles(repo);
expect("the person's .env files are found, without the keys file and the examples", files.length === 2, files.join());
const SHOW = 'echo "stripe=$STRIPE_API_KEY pw=$DEPLOY_PASSWORD db=$DATABASE_URL ant=$ANTHROPIC_API_KEY plain=$PLAIN_SETTING"';
const check = (command: string, extra: Partial<GateOptions> = {}) => runGate({ cwd: repo, command, baseSha: "abc", ...gateAccess(repo), ...extra }).done;
const shown = await check(SHOW);
expect("the checks get the test keys and no other secret", /stripe=sk_test_1 pw= db= ant= plain=kept/.test(shown.output), shown.output);
expect("the test keys pass the sandbox for secrets too", /stripe=sk_test_1 pw= /.test((await check(SHOW, { sandbox: "secrets" })).output));
const READ = `echo "[$(cat .env web/.env.local 2>/dev/null)]"`;
if (canHide()) {
  const read = await check(READ);
  expect("the checks cannot read the other .env files", read.ok && read.output === "[]", read.output);
  if (process.platform === "linux") {
    const undo = await check(`umount .env; ${READ}; id -u; echo made > made.txt`);
    expect("nor take the cover off, and they run as the same user", undo.ok && undo.output.endsWith(`[]\n${process.getuid!()}`), undo.output);
    rmSync(join(repo, "made.txt"));
  }
  expect("the files themselves are untouched", readFileSync(join(repo, ".env"), "utf8").startsWith("PAY="));
  if (canIsolate()) expect("without the network they are covered too", (await check(READ, { sandbox: "network" })).output === "[]");
} else {
  expect("where files cannot be hidden the checks still run", (await check(READ)).ok);
  expect(
    "and the report says so",
    agentKeysReport(repo, canHide()).warnings.some((w) => /cannot hide/.test(w)),
  );
}

// --- Build and the pipeline pass it all on ---
const store = new ThreadStore();
const project = store.addProject(repo);
store.saveSettings(project.id, { gate: "true" });
const seen: GateOptions[] = [];
const gate = (o: GateOptions) => {
  seen.push(o);
  return runGate(o);
};
const threads = new ThreadManager(store, { gate });
const t = threads.create(project.id, "add a line");
await until(() => seen.length > 0 && !threads.isRunning(t.id));
const s = started()[0];
expect("an agent in Build has the test key, and no API key", s.env.includes("STRIPE_API_KEY") && !s.env.includes("ANTHROPIC_API_KEY"), s.env.join());
expect("it is told the key's name, not its value", s.system.includes("STRIPE_API_KEY") && !s.system.includes("sk_test_1"));
expect("it is refused the repository's own .env files", s.disallowed.includes(`Read(/${repo}/**/.env.*)`));
expect("its checks get the keys", seen[0]?.keys?.STRIPE_API_KEY === "sk_test_1" && seen[0].hide?.length === 2);
await new LiveDelegate({ feature: { id: "f1", title: "a cart" }, globalCwd: home, log: () => {}, store, gate }).run({
  stage: "implement",
  scope: "service",
  service: "shop",
  repo: t.worktree,
  agent: "claude",
  model: "claude-sonnet-5-6",
  skills: [],
});
expect("so do a pipeline's agent and its checks", started()[1].env.includes("STRIPE_API_KEY") && seen[1]?.keys?.STRIPE_API_KEY === "sk_test_1");

// --- the server ---
const none = join(home, "none");
const server = createGarryServer({ registry: none, skills: none, routing: none, threads });
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/projects/${project.id}/agent-keys`;
const got = await (await fetch(api)).text();
expect("the server gives the names and never a value", got.includes("STRIPE_API_KEY") && !got.includes("sk_test_1"), got);
rmSync(keysFile);
const made = (await (await fetch(api, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()) as { exists: boolean };
expect("and sets the file up", made.exists && existsSync(keysFile));
server.close();

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
