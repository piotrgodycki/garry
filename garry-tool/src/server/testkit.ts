/**
 * A Garry server for the server's own selftests: its registry, home and skills in a
 * scratch folder, so a test may write anything without touching this checkout or ~/.garry.
 */
import { cpSync, mkdtempSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Record<string, unknown> | null;
  text: string;
}

export interface TestServer {
  port: number;
  /** the scratch folder: home/, registry/, skills-home/, ui/ */
  dir: string;
  registry: string;
  /** a request from host, with the headers a browser would set (Host and Origin included) */
  call(path: string, opts?: { method?: string; body?: unknown; headers?: Record<string, string>; host?: string }): Promise<Reply>;
  close(): Promise<void>;
}

/** Sets GARRY_HOME and the skills home first, since the stores read them when called. */
export async function startServer(opts: { hosts?: string[]; listen?: string; ui?: string } = {}): Promise<TestServer> {
  const dir = mkdtempSync(join(tmpdir(), "garry-server-"));
  process.env.GARRY_HOME = join(dir, "home");
  process.env.GARRY_SKILLS_HOME = join(dir, "skills-home");
  process.env.GARRY_TERMINAL = "off";
  delete process.env.GARRY_UI_ORIGINS;
  // no GitHub sign-in: the routes take their offline paths and nothing calls GitHub
  for (const v of ["GARRY_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"]) delete process.env[v];
  process.env.GH_CONFIG_DIR = join(dir, "gh");
  const registry = join(dir, "registry");
  cpSync(here("../../testdata/registry/frontend"), registry, { recursive: true });
  cpSync(here("../../../garry.routing.json"), join(dir, "garry.routing.json"));

  const { createGarryServer } = await import("./server.js");
  const { DeviceStore } = await import("./auth.js");
  const server = createGarryServer(
    { registry, skills: here("../../skills"), routing: join(dir, "garry.routing.json"), hosts: opts.hosts, ui: opts.ui },
    new DeviceStore(join(dir, "home", "devices.json")),
  );
  await new Promise<void>((r) => server.listen(0, opts.listen ?? "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;

  // node's fetch hides the Host and Origin headers a browser sends, so requests go raw
  const call: TestServer["call"] = (path, { method = "GET", body, headers = {}, host = "127.0.0.1" } = {}) =>
    new Promise((done, fail) => {
      const data = body === undefined ? undefined : JSON.stringify(body);
      const h: Record<string, string> = { host: `${host}:${port}`, ...(data ? { "content-type": "application/json" } : {}), ...headers };
      const req = request({ host, port, path, method, headers: h }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => (text += c));
        res.on("end", () => {
          let parsed: Record<string, unknown> | null = null;
          try {
            parsed = JSON.parse(text) as Record<string, unknown>;
          } catch {
            parsed = null;
          }
          done({ status: res.statusCode ?? 0, headers: res.headers, body: parsed, text });
        });
      });
      req.on("error", fail);
      req.end(data);
    });

  return {
    port,
    dir,
    registry,
    call,
    close: () =>
      new Promise((r) => {
        server.close(() => r());
        server.closeAllConnections();
      }),
  };
}

/** Prints each case and counts the failures; the exit code says whether all passed. */
export function cases(suite: string) {
  let failed = 0;
  return {
    expect(name: string, ok: boolean, detail: unknown = "") {
      console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})`}`);
      if (!ok) failed++;
    },
    done() {
      console.log(failed ? `\n${failed} ${suite} case(s) failed` : `\n${suite} behave as expected`);
      process.exitCode = failed ? 1 : 0;
    },
  };
}
