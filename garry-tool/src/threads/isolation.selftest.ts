/**
 * What an agent is allowed and given: a reviewer cannot edit, the skills folder is read-only, the
 * model comes from the routing profile, and no token of Garry's or GitHub's reaches the agent.
 * With a stand-in for Claude Code that records how it was started. Run with: pnpm -C garry-tool test:isolation
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const home = mkdtempSync(join(tmpdir(), "garry-isolation-"));
const argsFile = join(home, "args.jsonl");
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("./testdata/fake-claude.mjs", import.meta.url));
process.env.GARRY_FAKE_ARGS = argsFile;
// what must not reach an agent, and what Claude Code itself needs
process.env.GH_TOKEN = "gh-secret";
process.env.GITHUB_TOKEN = "github-secret";
process.env.GARRY_TOKEN = "garry-secret";
process.env.GARRY_PAIR_TOKEN = "pair-secret";
process.env.NPM_TOKEN = "npm-secret";
process.env.ANTHROPIC_API_KEY = "claude-needs-this";
process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-needs-this-too";

const { ThreadManager } = await import("./manager.js");
const { ThreadStore } = await import("./store.js");
const { agentEnv, toolsFor } = await import("./agent.js");
const { agentModel } = await import("../server/agent-model.js");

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
  model: string | null;
  allowed: string[];
  disallowed: string[];
  system: string;
  mode: string;
  env: string[];
  dirs: string[];
  cwd: string;
}
const started = (): Started[] =>
  readFileSync(argsFile, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Started);

const repo = join(home, "shop");
mkdirSync(repo);
const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, stdio: "pipe" });
git("init", "-q", "-b", "main");
git("config", "user.email", "t@example.com");
git("config", "user.name", "T");
writeFileSync(join(repo, "README.md"), "shop\n");
git("add", "-A");
git("commit", "-qm", "init");

const skills = join(home, "skills");
mkdirSync(skills);

const store = new ThreadStore();
const project = store.addProject(repo);
const threads = new ThreadManager(store);
threads.context = () => ({ prompt: "", dirs: [skills] });
threads.model = (t) => (t.role === "reviewer" ? "claude-opus-5-6" : "claude-haiku-5-5");

// --- a writer ---
const writer = threads.create(project.id, "add a line");
await until(() => !threads.isRunning(writer.id));
const w = started()[0];
expect("a writer may edit", w.allowed.includes("Edit") && w.allowed.includes("Write"), w.allowed.join(","));
expect("a writer accepts its own edits", w.mode === "acceptEdits", w.mode);
expect(
  "a writer cannot change the skills it was given to read",
  w.dirs.includes(skills) && w.disallowed.includes(`Edit(/${skills}/**)`),
  w.disallowed.join(","),
);
expect("a writer still cannot push", w.disallowed.includes("Bash(git push:*)"));
// --- no way around a hook ---
expect(
  "an agent is refused git commit by name, and git config and git -c, so it has no way to skip or switch off a hook",
  ["Bash(git commit:*)", "Bash(git config:*)", "Bash(git -c:*)"].every((d) => w.disallowed.includes(d)),
  w.disallowed.join(","),
);
expect("an agent is told that --no-verify is forbidden", /--no-verify/.test(w.system) && /never/i.test(w.system), w.system.slice(0, 300));
// Garry's own commit runs the repository's hooks: one that refuses stops it
writeFileSync(join(repo, ".git", "hooks", "pre-commit"), "#!/bin/sh\necho 'the hook says no'\nexit 1\n", { mode: 0o755 });
let refusedBy = "";
try {
  threads.commit(writer.id, "add a line");
} catch (e) {
  refusedBy = e instanceof Error ? e.message : String(e);
}
expect("Garry's commit runs the repository's hooks and stops when one refuses", /hook says no/.test(refusedBy), refusedBy.slice(0, 200));
expect("and nothing was committed past it", execFileSync("git", ["log", "--oneline"], { cwd: w.cwd }).toString().trim().split("\n").length === 1);
writeFileSync(join(repo, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
expect("a writer gets the model its role is routed to", w.model === "claude-haiku-5-5", String(w.model));
expect("a writer runs in the work's own copy", w.cwd.includes("worktrees"), w.cwd);

// --- a reviewer ---
const reviewer = threads.join(writer.id, "[review] look at the change", "Review", "reviewer");
await until(() => !threads.isRunning(reviewer.id));
const r = started()[1];
expect("a reviewer is not allowed to edit", !r.allowed.includes("Edit") && !r.allowed.includes("Write"), r.allowed.join(","));
expect("a reviewer may read and see the diff", r.allowed.includes("Read") && r.allowed.includes("Bash(git diff:*)"), r.allowed.join(","));
expect(
  "editing is refused to a reviewer outright",
  ["Edit", "Write", "NotebookEdit"].every((t) => r.disallowed.includes(t)),
  r.disallowed.join(","),
);
expect("a reviewer does not accept edits", r.mode === "default", r.mode);
expect("a reviewer gets the model its role is routed to", r.model === "claude-opus-5-6", String(r.model));

// --- a step of a chain writes like a writer ---
const step = threads.join(writer.id, "next step", "Step 2", "step");
await until(() => !threads.isRunning(step.id));
expect("a step of a chain may edit", started()[2].allowed.includes("Edit"));

// --- what reaches the agent ---
const leaked = [...new Set(started().flatMap((s) => s.env))];
expect(
  "no token of Garry's, GitHub's or a registry's reaches an agent",
  !leaked.some((k) => ["GH_TOKEN", "GITHUB_TOKEN", "GARRY_TOKEN", "GARRY_PAIR_TOKEN", "NPM_TOKEN"].includes(k)),
  leaked.join(","),
);
expect(
  "Claude Code keeps the plan it signs in with, and by default no API key",
  !leaked.includes("ANTHROPIC_API_KEY") && leaked.includes("CLAUDE_CODE_OAUTH_TOKEN"),
  leaked.join(","),
);
const env = agentEnv({ PATH: "/bin", HOME: "/h", AWS_SECRET_ACCESS_KEY: "x", DATABASE_PASSWORD: "x", MY_SECRET: "x", EDITOR: "vi", ANTHROPIC_BASE_URL: "u" });
expect("secrets and passwords in the environment are held back", !env.AWS_SECRET_ACCESS_KEY && !env.DATABASE_PASSWORD && !env.MY_SECRET);
expect("the rest of the environment passes", env.PATH === "/bin" && env.HOME === "/h" && env.EDITOR === "vi" && env.ANTHROPIC_BASE_URL === "u");

// --- the tool lists themselves ---
const none = toolsFor(undefined, []);
expect(
  "without skills there is nothing extra to refuse",
  none.disallowed.every((d) => !d.startsWith("Edit(")),
  none.disallowed.join(","),
);

// --- the model comes from the routing profile ---
const registry = join(home, "registry");
mkdirSync(registry);
const cfg = { registry, routing: undefined };
expect("a writer is routed as the implement stage", agentModel(cfg, undefined) === "claude-sonnet-5-6", String(agentModel(cfg, undefined)));
expect("a reviewer is routed as the review stage", agentModel(cfg, "reviewer") === "claude-sonnet-5-6", String(agentModel(cfg, "reviewer")));
expect("a step is routed as the implement stage", agentModel(cfg, "step") === "claude-sonnet-5-6");
expect(
  "a registry that cannot be read falls back to Garry's own profile",
  agentModel({ registry: join(home, "nowhere"), routing: undefined }, "reviewer") === "claude-sonnet-5-6",
);

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
