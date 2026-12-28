import { githubToken } from "../github/env.js";
import { json, readBody } from "../server/http.js";
import type { RouteGroup } from "../server/context.js";
import { acceptWork, resolveConflicts } from "./accept.js";
import { createLocalProject, type NewProject } from "./create.js";
import { ConflictError } from "./errors.js";
import { EXTRAS, PROJECT_KINDS } from "./kinds.js";
import { checkVersion, publishPreview, publishProject, type PublishRequest } from "./publish.js";

/**
 * Projects made on this computer. A paired phone may accept work, as it may commit it; making
 * and publishing a project is this computer's only.
 */
export const localRoutes: RouteGroup = async (req, res, path, { services: { threads }, local, project: active }) => {
  const m = req.method ?? "GET";
  const no = () => json(res, 405, { error: "method not allowed" });
  const fail = (e: unknown) => {
    const status = (e as { status?: unknown }).status;
    return json(res, typeof status === "number" ? status : 400, {
      error: String((e as Error).message ?? e),
      ...(e instanceof ConflictError ? { conflicts: e.files } : {}),
    });
  };
  const store = threads.store;

  if (path === "/api/project-kinds") {
    if (m !== "GET") return no();
    return json(res, 200, { kinds: PROJECT_KINDS, extras: Object.entries(EXTRAS).map(([id, { title, hint }]) => ({ id, title, hint })) });
  }

  if (path === "/api/projects/new") {
    if (m !== "POST") return no();
    if (!local) return json(res, 403, { error: "projects are made on the computer running Garry" });
    try {
      return json(res, 200, createLocalProject(store, (await readBody(req)) as NewProject, active.id));
    } catch (e) {
      return fail(e);
    }
  }

  const work = /^\/api\/threads\/([a-z0-9]{4,16})\/(accept|resolve)$/.exec(path);
  if (work) {
    if (m !== "POST") return no();
    try {
      const body = (await readBody(req)) as { ignoreChecks?: unknown };
      return json(res, 200, work[2] === "accept" ? acceptWork(threads, work[1], body.ignoreChecks === true) : resolveConflicts(threads, work[1]));
    } catch (e) {
      return fail(e);
    }
  }

  const pub = /^\/api\/projects\/([a-z0-9]{4,16})\/publish(\/check)?$/.exec(path);
  if (!pub) return false;
  const p = store.project(pub[1]);
  if (!p) return json(res, 404, { error: "no such project" });
  if (m !== "GET" && m !== "POST") return no();
  if (m === "POST" && !local) return json(res, 403, { error: "a project is published from the computer running Garry" });
  try {
    if (pub[2]) {
      if (m !== "POST") return no();
      // answered at once; the preview says when they are done
      void checkVersion(threads, p).catch(() => undefined);
      return json(res, 200, { checking: true });
    }
    if (m === "GET") return json(res, 200, await publishPreview(threads, p, githubToken()));
    return json(res, 200, await publishProject(threads, p, githubToken(), (await readBody(req)) as PublishRequest));
  } catch (e) {
    return fail(e);
  }
};
