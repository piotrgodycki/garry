import { resolveRouting, routeFor } from "../orchestrate/routing.js";
import type { ThreadManager } from "../threads/manager.js";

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
