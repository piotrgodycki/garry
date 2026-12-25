import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseEnv } from "node:util";

/**
 * The test keys of a repository: .env.agents in the person's own checkout, never committed. They
 * are the only keys its agents and its checks are given. Every other .env file stays with the
 * person: agents are refused reading them, and the checks find them empty where the system allows it.
 */

export const KEYS_FILE = ".env.agents";
export const EXAMPLE_FILE = ".env.agents.example";

/** A variable whose name says that it is a secret. */
export const SECRET = /(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY|CREDENTIALS?)$|^(GH|GITHUB|GARRY|NPM|AWS)_.*(TOKEN|KEY)/i;

/** Variables that never come from the file, whatever they hold, and why. */
const REFUSED: [RegExp, string][] = [
  [
    /^(ANTHROPIC_|CLAUDE_|AWS_BEARER_TOKEN_BEDROCK$)/,
    "Claude Code would bill the API with it instead of your plan. To use the API, set the key where Garry runs and choose it under who pays",
  ],
  [/^(GARRY_|(GH|GITHUB|GH_ENTERPRISE|GITHUB_ENTERPRISE)_TOKEN$)/, "agents and checks get no access to Garry or GitHub"],
  [/^(PATH|HOME|SHELL|ENV|BASH_ENV|NODE_OPTIONS|LD_.*|DYLD_.*|GIT_.*)$/, "it changes how programs run and is not a key"],
];

export interface AgentKeysReport {
  /** the repository has a .env.agents */
  exists: boolean;
  /** what the agents and the checks are given: names only, never a value */
  names: string[];
  refused: { name: string; why: string }[];
  /** what a person should look at; never a value */
  warnings: string[];
}

/** What a run is given. No file: null, and everything works as it did without one. */
export function agentKeys(repo: string): { keys: Record<string, string>; refused: AgentKeysReport["refused"] } | null {
  let text: string;
  try {
    text = readFileSync(join(repo, KEYS_FILE), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    // there, but unreadable: no keys, and still nothing else instead of them
    return { keys: {}, refused: [] };
  }
  const keys: Record<string, string> = {};
  const refused: AgentKeysReport["refused"] = [];
  for (const [name, value] of Object.entries(parseEnv(text))) {
    if (!value) continue;
    // an Anthropic key is refused under any name
    const why = value.startsWith("sk-ant-") ? REFUSED[0][1] : REFUSED.find(([re]) => re.test(name))?.[1];
    if (why) refused.push({ name, why });
    else keys[name] = value;
  }
  return { keys, refused };
}

const SKIP = new Set([".git", "node_modules", "dist", "build", ".next", "vendor", "target", ".venv"]);
const EXAMPLES = ["example", "sample", "template", "dist"];
const isExample = (name: string) => EXAMPLES.some((x) => name.endsWith(`.${x}`));

/** The person's own .env files in a checkout, by their real paths: not .env.agents, and not the examples. */
export function envFiles(repo: string, depth = 5): string[] {
  const out: string[] = [];
  const walk = (dir: string, left: number) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (left && !SKIP.has(e.name)) walk(join(dir, e.name), left - 1);
      } else if ((e.name === ".env" || e.name.startsWith(".env.")) && e.name !== KEYS_FILE && !isExample(e.name)) {
        try {
          out.push(realpathSync(join(dir, e.name)));
        } catch {
          // a link that leads nowhere
        }
      }
    }
  };
  walk(repo, depth);
  return [...new Set(out)];
}

/** What the checks of a repository with test keys are given, and the files kept from them. */
export function gateAccess(repo: string): { keys?: Record<string, string>; hide?: string[] } {
  const own = agentKeys(repo);
  return own ? { keys: own.keys, hide: envFiles(repo) } : {};
}

/**
 * The rules that keep an agent from reading .env files, for Claude Code. In the work's own copy the
 * examples stay readable; a rule for the whole disk cannot make exceptions, so it names the usual files.
 */
export function envRules(repo?: string): string[] {
  const anywhere = [".env", ".env.local", ".env.*.local", ".env.development", ".env.production", ".env.staging", KEYS_FILE];
  return [
    "Read(.env)",
    "Read(.env.*)",
    ...EXAMPLES.flatMap((x) => [`Read(!.env.${x})`, `Read(!.env.*.${x})`]),
    ...anywhere.map((f) => `Read(//**/${f})`),
    ...(repo ? [`Read(/${repo.replace(/[[\]*?\\]/g, "\\$&")}/**/.env.*)`] : []),
  ];
}

const urlOf = (value: string) => {
  try {
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? new URL(value) : null;
  } catch {
    return null;
  }
};

/** A guess from the name and the shape of the value; it only warns. */
function looksLikeProduction(name: string, value: string): boolean {
  if (/(^|_)(LIVE|PROD|PRODUCTION)(_|$)/i.test(name) || /^([a-z]{2}_)?(live|prod)_/i.test(value)) return true;
  return /(^|[.-])(prod|production|live)([.-]|$)/i.test(urlOf(value)?.hostname ?? "");
}

/** Worth comparing with .env: a secret, not a port, a mode or a database on this computer. */
function isSecretValue(name: string, value: string): boolean {
  const url = urlOf(value);
  if (url) return Boolean(url.password) && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  return value.length >= 8 && (SECRET.test(name) || /KEY/i.test(name));
}

const git = (repo: string, args: string[]) => {
  try {
    execFileSync("git", args, { cwd: repo, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

/** The state of a repository's test keys for a person: names and warnings, never a value. */
export function agentKeysReport(repo: string, canHide = true): AgentKeysReport {
  const own = agentKeys(repo);
  if (!own) return { exists: false, names: [], refused: [], warnings: [] };
  const warnings: string[] = [];
  if (git(repo, ["ls-files", "--error-unmatch", KEYS_FILE]))
    warnings.push(`${KEYS_FILE} is committed to Git: take it out (git rm --cached ${KEYS_FILE}) and replace its keys`);
  else if (!git(repo, ["check-ignore", "-q", KEYS_FILE])) warnings.push(`${KEYS_FILE} is not in .gitignore, so it could be committed`);

  const files = envFiles(repo);
  const theirs = new Map<string, string>();
  for (const f of files) {
    try {
      for (const v of Object.values(parseEnv(readFileSync(f, "utf8")))) if (v && !theirs.has(v)) theirs.set(v, relative(realpathSync(repo), f));
    } catch {
      // unreadable: nothing to compare with
    }
  }
  for (const [name, value] of Object.entries(own.keys)) {
    if (looksLikeProduction(name, value)) warnings.push(`${name} looks like a production key: use a test one`);
    const same = isSecretValue(name, value) ? theirs.get(value) : undefined;
    if (same) warnings.push(`${name} is the same as in ${same}: use a separate test key`);
  }
  if (files.length && !canHide)
    warnings.push("This computer cannot hide your other .env files from the checks. Agents still cannot read them, but the checks run with your rights");
  return { exists: true, names: Object.keys(own.keys), refused: own.refused, warnings };
}

const EXAMPLE = `# Test keys for Garry's agents and checks: names only, this file is committed.
# Copy it to ${KEYS_FILE} (never committed) and fill in test keys there.
# Agents can see them, so: test accounts only, the fewest rights, a low spending
# limit, a separate test database. No Anthropic key: Garry refuses it.
# STRIPE_SECRET_KEY=
# TEST_DATABASE_URL=
`;

/** Makes what is missing: .env.agents, its example, and the lines in .gitignore. Never changes a file of keys that is there. */
export function setUpAgentKeys(repo: string): void {
  const ignore = (line: string) => {
    const file = join(repo, ".gitignore");
    const now = existsSync(file) ? readFileSync(file, "utf8") : "";
    appendFileSync(file, `${now && !now.endsWith("\n") ? "\n" : ""}${line}\n`);
  };
  // ignored before it exists, so it is never there to be committed
  if (!git(repo, ["check-ignore", "-q", "--no-index", KEYS_FILE])) ignore(KEYS_FILE);
  if (git(repo, ["check-ignore", "-q", "--no-index", EXAMPLE_FILE])) ignore(`!${EXAMPLE_FILE}`);
  const make = (name: string, content: string, mode: number) => {
    try {
      writeFileSync(join(repo, name), content, { flag: "wx", mode });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  };
  make(EXAMPLE_FILE, EXAMPLE, 0o644);
  make(KEYS_FILE, readFileSync(join(repo, EXAMPLE_FILE), "utf8"), 0o600);
}
