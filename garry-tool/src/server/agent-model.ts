import { resolveRouting, routeFor } from "../orchestrate/routing.js";
import type { ThreadManager } from "../threads/manager.js";
import { loadBuiltinSkills, usableSkills } from "../orchestrate/skillsManifest.js";
import { pinnedSkills } from "../skills/pins.js";

/**
 * The model an agent in Build runs on, from the active routing profile: a
 * reviewer as the review stage, a writer or a step of a chain as implement.
 * A profile that cannot be read leaves the choice to Claude Code.
 */
export function agentModel(cfg: { registry: string; routing?: string }, role: "reviewer" | "step" | undefined): string | undefined {
  try {
    return routeFor(resolveRouting(cfg.routing, undefined, { registry: cfg.registry }), role === "reviewer" ? "review" : "implement").model || undefined;
  } catch {
    return undefined;
  }
}

/** Gives every agent turn the model its role is routed to. */
export function wireAgentModel(cfg: { registry: string; routing?: string }, threads: ThreadManager): void {
  threads.model ??= (t) => agentModel(cfg, t.role);
}

/**
 * What the reviewer of a pair is given on top of the layers: the pinned quality
 * skills (how to scope a review, what counts as a finding), unless one fails
 * Garry's audit.
 */
export function reviewerSkills(skillsRoot: string): { prompt: string; dirs: string[] } {
  const usable = new Map(usableSkills(loadBuiltinSkills(skillsRoot)).map((s) => [s.name, s]));
  const given = pinnedSkills(skillsRoot).flatMap((p) => {
    const s = usable.get(p.name);
    return s?.hasDoc && s.dir ? [{ name: s.name, dir: s.dir }] : [];
  });
  if (!given.length) return { prompt: "", dirs: [] };
  return {
    prompt: `For this review follow these skills. Read the SKILL.md of each before you look at the change: ${given.map((g) => `${g.name} (${g.dir})`).join(", ")}. Where a skill tells you to open an issue, a pull request or to run a tool you do not have, say what you would do instead of doing it.`,
    dirs: given.map((g) => g.dir),
  };
}

/** Gives the reviewer of a pair the review skills. */
export function wireRoleSkills(cfg: { skills: string }, threads: ThreadManager): void {
  let cached: { prompt: string; dirs: string[] } | null = null;
  threads.roleSkills ??= (t) => (t.role === "reviewer" || t.kind === "quality-review" ? (cached ??= reviewerSkills(cfg.skills)) : null);
}
