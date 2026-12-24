import type { RouteGroup } from "./context.js";
import { json } from "./http.js";
import { runsOf } from "./run-routes.js";

/**
 * The switch over every agent, for this machine and paired devices: stop them all
 * (nothing starts again until someone resumes), and resume.
 */
export const agentRoutes: RouteGroup = async (req, res, path, ctx) => {
  const { threads, queue } = ctx.services;
  if (!path.startsWith("/api/agents")) return false;
  if (req.method === "GET" && path === "/api/agents") return json(res, 200, { halted: threads.halted });
  if (req.method === "POST" && path === "/api/agents/stop") {
    const stopped = threads.haltAll();
    return json(res, 200, { stopped: stopped + runsOf(ctx.cfg, threads).stopAll(), halted: true });
  }
  if (req.method === "POST" && path === "/api/agents/resume") {
    threads.resume();
    queue.kick();
    return json(res, 200, { halted: false });
  }
  return json(res, 405, { error: "method not allowed" });
};
