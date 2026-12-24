import { spawn, type ChildProcess } from "node:child_process";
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
function gateEnv(baseSha: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GARRY_BASE: baseSha, CI: "1" };
  for (const key of Object.keys(env)) if (/^(GARRY_.*TOKEN|GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN)$/.test(key)) delete env[key];
  return env;
}

export const runGate: GateRunner = ({ cwd, command, baseSha, timeoutMs = GATE_TIMEOUT_MS }) => {
  const started = Date.now();
  // its own process group, so stopping ends whatever the command started
  const child: ChildProcess = spawn("sh", ["-c", command], { cwd, env: gateEnv(baseSha), stdio: ["ignore", "pipe", "pipe"], detached: true });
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
