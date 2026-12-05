/**
 * Every route group of the server, called the way the dashboard calls it on this
 * computer, against a scratch copy of the frontend test registry.
 * Run with: pnpm -C garry-tool test:routes
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cases, startServer } from "./testkit.js";

const s = await startServer();
const { call } = s;
const post = (path: string, body: unknown) => call(path, { method: "POST", body });
const del = (path: string) => call(path, { method: "DELETE" });
const feature = () => readFileSync(join(s.registry, "features", "FEAT-123-new-checkout.md"), "utf8");
const { expect, done } = cases("server routes");

try {
  // status
  expect("/health lists the endpoints", Array.isArray((await call("/health")).body?.endpoints));
  expect("/api/status answers", (await call("/api/status")).status === 200);
  expect("/api/live takes any number of hours", (await call("/api/live?hours=99999")).status === 200);
  expect("/api/models lists the models", ((await call("/api/models")).body?.models as unknown[]).length > 0);
  expect("/api/service-kinds lists the kinds", Array.isArray((await call("/api/service-kinds")).body?.kinds));

  // features
  const list = (await call("/api/features")).body?.features as { id: string }[];
  expect(
    "the features are listed",
    list.some((f) => f.id === "FEAT-123"),
  );
  expect("a feature without a title is refused", (await post("/api/features", {})).status === 400);
  const created = await post("/api/features", { title: "Saved carts", services: ["shell"] });
  const id = String(created.body?.id);
  expect("a feature is created", created.status === 200 && id.startsWith("FEAT-"), created.body);
  expect("its plan is built", Array.isArray((await call("/api/features/FEAT-123/plan")).body?.tasks));
  expect("its pull requests are listed", Array.isArray((await call("/api/features/FEAT-123/prs")).body?.prs));
  expect("an unknown model is refused", (await post("/api/features/FEAT-123/service-models", { service: "shell", model: "gpt" })).status === 400);
  await post("/api/features/FEAT-123/service-models", { service: "shell", model: "claude-haiku-5-5" });
  const models = (await call("/api/features/FEAT-123/service-models")).body?.serviceModels as Record<string, string>;
  expect("a service's model is kept", models?.shell === "claude-haiku-5-5");

  const stream = await fetch(`http://127.0.0.1:${s.port}/api/features/FEAT-123/stream`);
  const reader = stream.body!.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
  expect("the run streams as server-sent events", stream.headers.get("content-type") === "text/event-stream" && first.includes("event: feature"));

  expect(
    "a status moves a feature to a stage",
    (await post("/api/features/FEAT-123/status", { status: "review" })).status === 200 && /\nstatus: review\n/.test(feature()),
  );
  expect("a status that is no stage is refused", (await post("/api/features/FEAT-123/status", { status: "banana" })).status === 400);
  const injected = await post("/api/features/FEAT-123/status", { status: "done\ntitle: hijacked" });
  expect("a status cannot add lines to the frontmatter", injected.status === 400 && !feature().includes("hijacked"), injected.status);
  const before = feature();
  const lookalike = await post("/api/features/FEAT.123/status", { status: "test" });
  expect("a feature id is matched as written, not as a pattern", lookalike.status === 404 && feature() === before, lookalike.status);
  const bracket = await post("/api/features/FEAT-(/status", { status: "test" });
  expect("an id with a bracket is a 404, not a crash", bracket.status === 404, bracket.status);

  expect("a feature is removed", (await del(`/api/features/${id}`)).status === 200);
  expect("removing it again is a 404", (await del(`/api/features/${id}`)).status === 404);

  // registry, services, architecture, stacks, routing
  expect("the registry is read", Array.isArray((await call("/api/registry")).body?.services));
  expect("the registry's files are listed", Array.isArray((await call("/api/registry/files")).body?.entries));
  const file = await call("/api/registry/file?path=features/FEAT-123-new-checkout.md");
  expect("a registry file is read", file.status === 200 && JSON.stringify(file.body).includes("FEAT-123"));
  expect("a file outside the registry is not read", (await call("/api/registry/file?path=../../etc/passwd")).status >= 400);
  expect("a registry file is written", (await post("/api/registry/file", { path: "notes.md", content: "hello\n" })).status === 200);
  expect("and reads back", readFileSync(join(s.registry, "notes.md"), "utf8") === "hello\n");
  expect("a service without a kind is refused", (await post("/api/registry/services", { name: "x" })).status === 400);
  expect("the architecture board is read", Array.isArray((await call("/api/architecture")).body?.components));
  expect("an invalid board is refused", (await post("/api/architecture", { nodes: "no" })).status === 400);
  expect("the stacks and the catalog are read", Array.isArray((await call("/api/stacks")).body?.catalog));
  expect("a stack is checked", Array.isArray((await post("/api/stacks/check", { technologies: ["react"] })).body?.issues));
  expect("the routing is read", (await call("/api/routing")).status === 200);
  expect("the routing profiles are listed", (await call("/api/routings")).status === 200);
  expect("a routing change needs a stage", (await post("/api/routing", { model: "claude-haiku-5-5" })).status === 400);
  expect("a stage gets a model", (await post("/api/routing", { stage: "spec", model: "claude-haiku-5-5" })).status === 200);

  // layers
  expect("the layers are read", (await call("/api/layers")).status === 200);
  expect("a layer needs a scope", (await post("/api/layers", { layer: {} })).status === 400);
  expect("the project's layer is saved", (await post("/api/layers", { scope: { level: "project" }, layer: { notes: "be brief" } })).status === 200);
  expect("an unknown repository has no agent context", (await call("/api/layers/agent?repo=nope")).status === 404);

  // skills
  expect("the skills are listed", Array.isArray((await call("/api/skills")).body?.skills));
  expect("the audit rules are listed", Array.isArray((await call("/api/skills/audit-rules")).body?.rules));
  expect("a pre-installed skill's doc is read", typeof (await call("/api/skills/api-contract/doc")).body?.doc === "string");
  expect("a pre-installed skill is audited", (await call("/api/skills/api-contract/audit")).body?.audit !== null);
  expect("an unknown skill is a 404", (await call("/api/skills/nope/doc")).status === 404);
  const md = "---\nname: routes-check\ndescription: checks the routes\nstage: review\n---\n\n# routes-check\n";
  expect("a skill is installed from its text", (await post("/api/skills/install", { content: md })).body?.installed === true);
  expect("installing it twice is a conflict", (await post("/api/skills/install", { content: md })).status === 409);
  expect("its doc is read", (await call("/api/skills/routes-check/doc")).body?.source === "local");
  expect("it is turned off outside its layers", (await post("/api/skills/routes-check/everywhere", { on: false })).status === 200);
  expect("it is removed", (await del("/api/skills/routes-check")).status === 200);
  expect("removing it again is a 404", (await del("/api/skills/routes-check")).status === 404);
  expect("a pre-installed skill cannot be taken", (await post("/api/skills/install", { content: md.replace("routes-check", "spec-draft") })).status === 409);

  // Garry projects
  expect("the projects are listed", Array.isArray((await call("/api/garry-projects")).body?.projects));
  const project = await post("/api/garry-projects", { name: "Routes" });
  const pid = String(project.body?.id);
  expect("a project is created", project.status === 200 && Boolean(project.body?.id), project.body);
  expect("it is renamed", (await post(`/api/garry-projects/${pid}`, { name: "Routes 2" })).body?.name === "Routes 2");
  const exported = await call(`/api/garry-projects/${pid}/export`);
  expect("it is exported as a download", String(exported.headers["content-disposition"]).includes(`${pid}.garry.json`));
  expect("it is removed", (await del(`/api/garry-projects/${pid}`)).status === 200);

  // terminals, threads, Garry's own commands
  expect("the terminals say they are off", (await call("/api/terminals")).body?.enabled === false);
  expect("a terminal needs a folder", (await post("/api/terminals", { root: "nowhere" })).status >= 400);
  expect("an unknown terminal is a 404", (await call("/api/terminals/zz")).status === 404);
  expect("the threads are listed", (await call("/api/threads")).status === 200);
  expect("Garry's commands are listed", Array.isArray((await call("/api/garry/commands")).body?.commands));
} finally {
  await s.close();
}
done();
