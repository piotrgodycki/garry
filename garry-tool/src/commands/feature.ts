import { resolve, join } from "node:path";
import { defaultRegistry, defaultSkillsRoot } from "../paths.js";
import { existsSync } from "node:fs";
import pc from "picocolors";
import { renderBanner, tagline } from "../ui/banner.js";
import { buildPlan, runPlan } from "../orchestrate/plan.js";
import { DryRunDelegate } from "../orchestrate/delegate.js";
import { LiveDelegate, missingWorktrees } from "../orchestrate/live.js";
import { ThreadStore } from "../threads/store.js";
import { GATE_IDS, PipelineRuns, type GateId, type PipelineRun } from "../orchestrate/run.js";
import { setFeatureStatus } from "../registry/features.js";
import { garryHome } from "../server/auth.js";
import { loadWorkspace } from "../workspace/workspace.js";
import { listFeatures } from "../orchestrate/plan.js";
import { createFeature } from "../registry/features.js";

const FLAGS = ["registry", "skills", "routing", "root", "ws", "goal", "services", "contracts", "approve", "decline", "note"] as const;

const HELP = `garry feature <featId> [options]
garry feature new "<title>" [--goal <text>] [--services <a,b>] [--contracts <events.json,...>]
garry feature list

Orchestrate a cross service feature through the SDLC. It composes the pipeline
from the skills manifest, builds the service dependency graph (contract first),
resolves the model and agent routing per stage, and delegates per service across
the workspace.

Options:
  --registry <path>  registry root (default: ./registry, else ~/.garry/registry)
  --skills <path>    skills root (default: the skills shipped with garry)
  --routing <file>   routing matrix (default: garry.routing.json)
  --root <dir>       workspaces root, used to locate the worktrees
  --ws <dir>         explicit workspace directory
  --live             hand each task to an agent (Claude Code) instead of a dry run;
                     run it again to go on after a question or a failure
  --approve <gate>   say yes at the gate the run waits at (spec, contracts,
                     integrate) and go on
  --decline <gate>   say no at that gate; the run stays there
  --note <text>      a note kept with the yes or the no
  --help, -h         show this help

new writes features/FEAT-<n>-<slug>.md in the registry at the spec stage; the
dashboard and the phone do the same.

By default this is a dry run: it prints the plan and the delegations without
calling a model. With --live each task runs as one turn of Claude Code (the
claude command, signed in with your plan; GARRY_CLAUDE_BIN points at another):
the global stages in the registry, each service's stages only in its worktree,
so --live needs the workspace (garry ws create <featId>).

A live run stops at its gates and waits for you: after the spec, before the
services are implemented when the feature changes a contract, and before
integrating. It also stops when an agent asks something, wants your yes for a
step, or fails. The run is kept in ~/.garry/runs, so the dashboard shows the
same run and can answer the same gates.
`;

interface FeatureArgs {
  featId?: string;
  title?: string;
  goal?: string;
  services?: string;
  contracts?: string;
  registry: string;
  skills: string;
  routing: string;
  root?: string;
  ws?: string;
  live: boolean;
  approve?: string;
  decline?: string;
  note?: string;
  help: boolean;
}

function parse(argv: string[]): FeatureArgs {
  const values: Record<string, string> = {};
  const positional: string[] = [];
  let help = false;
  let live = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") help = true;
    else if (a === "--live") live = true;
    else if (a.startsWith("--")) {
      const key = a.slice(2);
      const val = argv[i + 1];
      if ((FLAGS as readonly string[]).includes(key) && val !== undefined && !val.startsWith("--")) {
        values[key] = val;
        i++;
      }
    } else {
      positional.push(a);
    }
  }
  return {
    featId: positional[0],
    title: positional.slice(1).join(" "),
    goal: values.goal,
    services: values.services,
    contracts: values.contracts,
    registry: values.registry ?? defaultRegistry(),
    skills: values.skills ?? defaultSkillsRoot(),
    routing: values.routing ?? "garry.routing.json",
    root: values.root,
    ws: values.ws,
    live,
    approve: values.approve,
    decline: values.decline,
    note: values.note,
    help,
  };
}

function findWorktrees(args: FeatureArgs): Record<string, string> | undefined {
  let wsDir: string | undefined;
  if (args.ws) wsDir = resolve(args.ws);
  else if (args.root && args.featId) wsDir = resolve(args.root, args.featId);
  if (!wsDir || !existsSync(join(wsDir, ".garry-workspace.json"))) return undefined;
  const state = loadWorkspace(wsDir);
  const map: Record<string, string> = {};
  for (const r of state.repos) map[r.service] = r.dir;
  return map;
}

export async function runFeature(argv: string[]): Promise<void> {
  const args = parse(argv);
  if (args.help || !args.featId) {
    console.log(HELP);
    return;
  }
  const csv = (v?: string) =>
    (v ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  if (args.featId === "new") {
    if (!args.title) throw new Error('garry feature new needs a title: garry feature new "Quick cart in the header"');
    const f = createFeature(args.registry, { title: args.title, goal: args.goal, services: csv(args.services), contractChanges: csv(args.contracts) });
    console.log(pc.green(`Created ${f.id}: ${f.title}`) + pc.dim(`  ${f.file}`));
    return;
  }
  if (args.featId === "list") {
    const all = listFeatures(args.registry);
    if (!all.length) console.log(pc.dim(`No features in ${args.registry} yet. garry feature new "<title>"`));
    for (const f of all)
      console.log(`${pc.bold(f.id.padEnd(10))} ${f.status.padEnd(10)} ${f.title}${f.services.length ? pc.dim(`  ${f.services.join(", ")}`) : ""}`);
    return;
  }

  console.log("\n" + renderBanner());
  console.log(tagline() + "\n");

  const plan = buildPlan({
    registry: args.registry,
    skillsRoot: args.skills,
    routingFile: args.routing,
    featureId: args.featId,
    worktrees: findWorktrees(args),
  });

  console.log(pc.bold(`Feature ${plan.feature.id}: ${plan.feature.title}`));
  console.log(`  services (delegation order): ${plan.order.join(" -> ")}`);
  console.log(`  contract changes: ${plan.feature.contractChanges.join(", ") || "(none)"}`);
  console.log(`  tasks: ${plan.tasks.length}`);

  const gate = args.approve ?? args.decline;
  if (!args.live && !gate) {
    console.log("\n" + pc.dim("Pipeline (dry run):") + "\n");
    await runPlan(plan, new DryRunDelegate());
    console.log("\n" + pc.green("Plan complete. This was a dry run; no model was called."));
    return;
  }

  // checked before any stage runs, so a live run never stops half way for want of a worktree
  const missing = missingWorktrees(plan);
  if (missing.length)
    throw new Error(`--live needs a worktree for ${missing.join(", ")}: make the workspace first (garry ws create ${plan.feature.id}), or pass --ws or --root`);
  console.log("\n" + pc.dim("Pipeline (live):") + "\n");
  const runs = new PipelineRuns(join(garryHome(), "runs"), { onStage: (id, stage) => void setFeatureStatus(args.registry, id, stage) });
  const delegate = new LiveDelegate({ feature: plan.feature, globalCwd: resolve(args.registry), store: new ThreadStore() });
  if (gate) {
    if (!(GATE_IDS as readonly string[]).includes(gate)) throw new Error(`gate: one of ${GATE_IDS.join(", ")}`);
    runs.decide(plan, delegate, gate as GateId, args.approve !== undefined, args.note);
  } else runs.start(plan, delegate);
  await runs.idle(plan.feature.id);
  console.log("\n" + runSummary(runs.get(plan.feature.id)!));
}

/** Where the run stands and what a person does next. */
export function runSummary(run: PipelineRun): string {
  const id = run.featureId;
  if (run.status === "done") return pc.green("Run complete. Review the changes in each worktree before you push them (garry ws status).");
  if (run.status === "gate") {
    const g = run.gates.find((x) => x.id === run.gate)!;
    const said = g.status === "declined" ? pc.yellow(`You declined here${g.note ? `: ${g.note}` : ""}. `) : "";
    return `${pc.bold(`Waiting for you at the ${g.id} gate.`)} ${said}${g.title}\n  yes: garry feature ${id} --approve ${g.id}\n  no:  garry feature ${id} --decline ${g.id} --note "<why>"`;
  }
  const t = run.tasks.find((x) => x.status === "needs-you" || x.status === "failed");
  const who = t ? `[${t.stage}] ${t.service ?? "supervisor"}` : "The run";
  const last = run.log[run.log.length - 1]?.text ?? "";
  return `${pc.bold(`${who} ${t?.status === "failed" ? "failed" : "needs you"}.`)} ${t?.said ?? last}\n  Sort it out in the worktree, then go on: garry feature ${id} --live`;
}
