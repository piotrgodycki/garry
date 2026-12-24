import type { RouteGroup } from "./context.js";
import { json } from "./http.js";
import { usage } from "../threads/usage.js";
import { runsOf } from "./run-routes.js";

/**
 * The switch over every agent, for this machine and paired devices: stop them all
 * (nothing starts again until someone resumes), and resume.
 */
export const agentRoutes: RouteGroup = async (req, res, path, ctx) => {
  const { threads, queue } = ctx.services;
  // what the agents used, for this machine and paired devices
  if (req.method === "GET" && path === "/api/usage") {
    const days = Number(ctx.url.searchParams.get("days") ?? 7);
    return json(res, 200, usage(threads.store, { days: Number.isFinite(days) ? days : 7, projectId: ctx.url.searchParams.get("project") ?? undefined }));
  }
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
