/**
 * Who the server answers and who may write: host names, origins, the dashboard's own
 * files, and what a paired device may not do. The paired device cases need a
 * non-loopback address to play the other device and are skipped without one.
 * Run with: pnpm -C garry-tool test:guards
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reachableAddresses } from "./pairing.js";
import { cases, startServer } from "./testkit.js";

const remote = reachableAddresses()[0];
const ui = mkdtempSync(join(tmpdir(), "garry-ui-"));
mkdirSync(join(ui, "assets"));
writeFileSync(join(ui, "index.html"), "<!doctype html><title>garry dashboard</title>");
writeFileSync(join(ui, "assets", "app-1234.js"), "console.log(1)");

const s = await startServer({ hosts: ["garry.test", ...(remote ? [remote] : [])], listen: remote ? "0.0.0.0" : "127.0.0.1", ui });
const { call, port } = s;
const own = `http://127.0.0.1:${port}`;
const evil = { origin: "http://evil.example" };
const { expect, done } = cases("server guards");

try {
  // host names: a page that rebinds its own domain to 127.0.0.1 is still not this computer
  expect("a rebound host name is refused", (await call("/api/registry", { headers: { host: `rebound.example:${port}` } })).status === 403);
  expect("a host name given with --host is answered", (await call("/health", { headers: { host: `garry.test:${port}` } })).status === 200);
  expect("a malformed Host header is refused", (await call("/health", { headers: { host: "[nope" } })).status === 403);
  const pre = await call("/api/features", { method: "OPTIONS", headers: evil });
  expect("a preflight is answered with the allowed methods", pre.status === 204 && String(pre.headers["access-control-allow-methods"]).includes("DELETE"));

  // writes on this computer: the CLI and Garry's own pages, never another site
  const check = { technologies: ["react"] };
  expect("a write with no Origin (the CLI, curl) passes", (await call("/api/stacks/check", { method: "POST", body: check })).status === 200);
  expect("a write from another site is refused", (await call("/api/stacks/check", { method: "POST", body: check, headers: evil })).status === 403);
  expect("a delete from another site is refused", (await call("/api/stacks/nothing", { method: "DELETE", headers: evil })).status === 403);
  expect(
    "a write from the dashboard's own origin passes",
    (await call("/api/stacks/check", { method: "POST", body: check, headers: { origin: own } })).status === 200,
  );
  const dev = { origin: "http://localhost:3000" };
  expect("a write from the dashboard's dev server passes", (await call("/api/stacks/check", { method: "POST", body: check, headers: dev })).status === 200);
  process.env.GARRY_UI_ORIGINS = " http://a.test , http://b.test";
  expect(
    "GARRY_UI_ORIGINS adds origins",
    (await call("/api/stacks/check", { method: "POST", body: check, headers: { origin: "http://b.test" } })).status === 200,
  );
  delete process.env.GARRY_UI_ORIGINS;
  expect(
    "an origin is matched whole, not as a prefix",
    (await call("/api/stacks/check", { method: "POST", body: check, headers: { origin: `${own}.evil.example` } })).status === 403,
  );

  // reads on this computer: any site open in the browser can reach localhost
  expect("another site cannot read the registry", (await call("/api/registry", { headers: evil })).status === 403);
  expect(
    "another site cannot read a registry file",
    (await call("/api/registry/file?path=features/FEAT-123-new-checkout.md", { headers: evil })).status === 403,
  );
  expect("another site cannot list the threads", (await call("/api/threads", { headers: evil })).status === 403);
  expect("the dashboard's own pages still read", (await call("/api/registry", { headers: { origin: own } })).status === 200);

  expect("another site cannot list devices", (await call("/api/devices", { headers: evil })).status === 403);
  expect("another site cannot mint pairing codes", (await call("/api/pair/codes", { method: "POST", headers: evil })).status === 403);
  expect("this computer lists devices", (await call("/api/devices")).status === 200);

  expect("an unknown read is 404", (await call("/api/nothing")).status === 404);
  expect("an unknown write is 405", (await call("/api/nothing", { method: "POST", body: {} })).status === 405);

  // the dashboard's files
  const index = await call("/build");
  expect("a client side route gets the dashboard", index.status === 200 && index.text.includes("garry dashboard"));
  expect("the dashboard cannot be framed", index.headers["x-frame-options"] === "DENY" && index.headers["referrer-policy"] === "no-referrer");
  expect("a hashed asset is cached for good", String((await call("/assets/app-1234.js")).headers["cache-control"]).includes("immutable"));
  const escape = await call("/%2e%2e/%2e%2e/etc/passwd");
  expect("a path out of the dashboard's folder gets the dashboard", escape.status === 200 && escape.text.includes("garry dashboard"));
  expect("/health is the API, not the dashboard", (await call("/health")).body?.ok === true);
  expect("an unknown /api path is not the dashboard", (await call("/api/nothing")).headers["content-type"] === "application/json");

  if (!remote) console.log("no non-loopback address on this machine: paired device cases skipped");
  else {
    const at = { host: remote };
    const code = (await call("/api/pair/codes", { method: "POST" })).body?.code;
    const token = (await call("/api/pair", { ...at, method: "POST", body: { code, name: "phone" } })).body?.token as string;
    const phone = { ...at, headers: { authorization: `Bearer ${token}` } };
    const app = { ...at, headers: { authorization: `Bearer ${token}`, origin: "http://localhost:8081" } };
    expect("a device that never paired is refused", (await call("/api/registry", at)).status === 401);
    expect("an app on its own origin reads with its token", (await call("/api/registry", app)).status === 200);
    expect("an app on its own origin writes with its token", (await call("/api/stacks/check", { ...app, method: "POST", body: check })).status === 200);

    const cookieCode = (await call("/api/pair/codes", { method: "POST" })).body?.code;
    const paired = await call("/api/pair", { ...at, method: "POST", body: { code: cookieCode, name: "browser", session: "cookie" } });
    const cookie = String(paired.headers["set-cookie"] ?? "").split(";")[0];
    expect("a paired browser reads", (await call("/api/registry", { ...at, headers: { cookie } })).status === 200);
    expect("another site cannot read with a paired browser's cookie", (await call("/api/registry", { ...at, headers: { cookie, ...evil } })).status === 403);

    const thisComputerOnly: [string, string][] = [
      ["GET", "/api/terminals"],
      ["GET", "/api/registry/files"],
      ["GET", "/api/github"],
      ["POST", "/api/garry-projects"],
      ["DELETE", "/api/features/FEAT-123"],
      ["DELETE", "/api/registry/services/shell"],
      ["DELETE", "/api/stacks/web"],
      ["DELETE", "/api/routings/default"],
      ["DELETE", "/api/architecture"],
      ["GET", "/api/devices"],
    ];
    for (const [method, path] of thisComputerOnly) {
      const r = await call(path, { ...phone, method, ...(method === "POST" ? { body: {} } : {}) });
      expect(`a paired device gets 403 for ${method} ${path}`, r.status === 403, r.status);
    }
    expect("a paired device reads the list of projects", (await call("/api/garry-projects", phone)).status === 200);

    const folder = join(s.dir, "on-this-computer");
    mkdirSync(folder);
    writeFileSync(join(folder, "SKILL.md"), "---\nname: from-disk\ndescription: read from this computer\nstage: review\n---\n\n# from-disk\n");
    const fromPath = await call("/api/skills/install", { ...phone, method: "POST", body: { path: folder } });
    expect("a paired device cannot install a skill from a folder on this computer", fromPath.status === 403, fromPath.status);
    const upload = "---\nname: uploaded\ndescription: sent from the phone\nstage: review\n---\n\n# uploaded\n";
    expect(
      "a paired device previews a skill it uploads",
      (await call("/api/skills/install", { ...phone, method: "POST", body: { content: upload, dryRun: true } })).status === 200,
    );
  }
} finally {
  await s.close();
}
done();
