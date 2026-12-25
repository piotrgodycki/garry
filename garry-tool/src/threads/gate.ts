import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { withheld } from "./agent.js";
import type { ThreadEvent } from "./store.js";

/**
 * A project's checks (its gate): one command Garry runs in a thread's worktree after
 * an agent's turn. The agent never runs it; Garry does, and sends a red result back.
 */

export interface GateOptions {
  cwd: string;
  command: string;
  baseSha: string;
  timeoutMs?: number;
  /** secrets: no password, key or token in the environment; network: that, and no network */
  sandbox?: "off" | "secrets" | "network";
  /** the repository's test keys (.env.agents); when it has that file, no other secret reaches the checks */
  keys?: Record<string, string>;
  /** the person's own .env files, which the checks find empty where this computer can do that */
  hide?: string[];
}

export interface GateResult {
  ok: boolean;
  /** the end of what the checks printed */
  output: string;
  seconds: number;
  /** a person stopped them before they finished */
  stopped: boolean;
}

export interface RunningGate {
  stop(): void;
  done: Promise<GateResult>;
}

export type GateRunner = (opts: GateOptions) => RunningGate;

export const GATE_TIMEOUT_MS = 10 * 60_000;
const KEEP = 4000;

/** The checks run the project's own code, so they get no token of Garry's or of GitHub. */
function gateEnv(baseSha: string, sandboxed: boolean, keys?: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GARRY_BASE: baseSha, CI: "1" };
  for (const key of Object.keys(env))
    if (/^(GARRY_.*TOKEN|GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN)$/.test(key) || ((sandboxed || keys) && withheld(key))) delete env[key];
  return Object.assign(env, keys);
}

interface Limits {
  network?: boolean;
  hide?: string[];
}

// covers each file with an empty one, then runs the command as the same user in a namespace of its own, where the covers cannot be taken off
const COVER = 'while [ "$1" != -- ]; do mount --bind /dev/null "$1" || exit 126; shift; done; shift; exec "$@"';

/** How this computer runs a command with no network or without some files: new namespaces on Linux, the system's sandbox on macOS. */
function isolated(command: string, { network = false, hide = [] }: Limits): [string, string[]] | null {
  if (process.platform === "linux") {
    if (!hide.length) return ["unshare", ["-r", "-n", "sh", "-c", command]];
    const own = ["unshare", "-U", "-m", `--map-user=${process.getuid!()}`, `--map-group=${process.getgid!()}`, "sh", "-c", command];
    return ["unshare", ["-r", "-m", ...(network ? ["-n"] : []), "sh", "-c", COVER, "sh", ...hide, "--", ...own]];
  }
  if (process.platform === "darwin") {
    const files = hide.map((f) => `(deny file-read* (literal ${JSON.stringify(f)}))`).join("");
    return ["sandbox-exec", ["-p", `(version 1)(allow default)${network ? "(deny network*)" : ""}${files}`, "sh", "-c", command]];
  }
  return null;
}

const works = (limits: Limits): boolean => {
  const how = isolated("true", limits);
  return !!how && spawnSync(how[0], how[1], { stdio: "ignore", timeout: 10_000 }).status === 0;
};

let isolates: boolean | undefined;
let hides: boolean | undefined;

/** Whether this computer can cut a command off from the network. Asked once. */
export function canIsolate(): boolean {
  return (isolates ??= works({ network: true }));
}

/** Whether this computer can keep files from a command. Asked once, with a file that is always there. */
export function canHide(): boolean {
  return (hides ??= works({ hide: [process.execPath] }));
}

const NOT_ISOLATED =
  "The checks could not be cut off from the network on this computer, so they were not run. Set the sandbox for checks to secrets or off in the project's settings, or allow unprivileged user namespaces (Linux).";

export const runGate: GateRunner = ({ cwd, command, baseSha, timeoutMs = GATE_TIMEOUT_MS, sandbox = "off", keys, hide = [] }) => {
  const started = Date.now();
  // asked for no network and this computer cannot give it: red, never open
  if (sandbox === "network" && !canIsolate()) return { stop: () => {}, done: Promise.resolve({ ok: false, output: NOT_ISOLATED, seconds: 0, stopped: false }) };
  const limits: Limits = { network: sandbox === "network", hide: hide.length && canHide() ? hide : [] };
  const [bin, args] = ((limits.network || limits.hide?.length) && isolated(command, limits)) || ["sh", ["-c", command]];
  // its own process group, so stopping ends whatever the command started
  const child: ChildProcess = spawn(bin, args, { cwd, env: gateEnv(baseSha, sandbox !== "off", keys), stdio: ["ignore", "pipe", "pipe"], detached: true });
  let output = "";
  let stopped = false;
  let timedOut = false;
  const take = (d: unknown) => (output = (output + String(d)).slice(-KEEP));
  child.stdout?.on("data", take);
  child.stderr?.on("data", take);
  const kill = () => {
    try {
      process.kill(-child.pid!, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  };
  const timer = setTimeout(() => {
    timedOut = true;
    kill();
  }, timeoutMs);
  timer.unref();

  const done = new Promise<GateResult>((resolve) => {
    const finish = (ok: boolean, extra = "") => {
      clearTimeout(timer);
      resolve({ ok: ok && !stopped && !timedOut, output: (output.trim() + extra).trim(), seconds: Math.round((Date.now() - started) / 1000), stopped });
    };
    child.on("error", (e) => finish(false, `\n${e.message}`));
    child.on("close", (code) =>
      finish(
        code === 0,
        stopped ? "\nStopped before the checks finished." : timedOut ? `\nThe checks did not finish in ${Math.round(timeoutMs / 60_000)} minutes.` : "",
      ),
    );
  });
  return {
    stop: () => {
      stopped = true;
      kill();
    },
    done,
  };
};

type GateEvent = Extract<ThreadEvent, { type: "gate" }>;

/** The latest result of the checks in a thread, if they ever ran. */
export function lastGate(events: ThreadEvent[]): GateEvent | null {
  for (let i = events.length - 1; i >= 0; i--) if (events[i].type === "gate") return events[i] as GateEvent;
  return null;
}

/** The work as it stands did not pass its checks. */
export const redGate = (events: ThreadEvent[]): boolean => lastGate(events)?.ok === false;

/** Red results in a row since a person last wrote: how often the agent already tried to fix them. */
export function redInARow(events: ThreadEvent[]): number {
  let n = 0;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === "user" && !e.auto) break;
    if (e.type === "gate") {
      if (e.ok) break;
      n++;
    }
  }
  return n;
}

/** The last line the checks printed: usually what failed. */
export const gateSummary = (output: string): string => output.trim().split(/\n+/).pop()?.trim() ?? "";

/** What the agent is told when its work did not pass. */
export const gateFix = (command: string, output: string): string =>
  `The project's checks failed after your changes. Garry ran: ${command}\n\nThey printed:\n${output || "(nothing)"}\n\nFix what they report without weakening or skipping the checks, then say what you changed. If a failure has nothing to do with your changes, say so and stop.`;
