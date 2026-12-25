/**
 * The README's screenshots, taken from the real dashboard and the iPhone app's web build against a demo
 * project. Run after a change to how Garry looks:
 *   pnpm -C garry-ui build && pnpm -C garry-mobile export:web
 *   pnpm -C garry-tool readme-shots
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";

const home = mkdtempSync(join(tmpdir(), "garry-readme-"));
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("./readme-agent.mjs", import.meta.url));
const ui = fileURLToPath(new URL("../../garry-ui/dist", import.meta.url));
const phoneApp = fileURLToPath(new URL("../../garry-mobile/dist", import.meta.url));
const out = fileURLToPath(new URL("../../docs/screenshots", import.meta.url));
if (!existsSync(join(ui, "index.html"))) throw new Error("build the dashboard first: pnpm -C garry-ui build");
mkdirSync(out, { recursive: true });

const { createGarryServer } = await import("../src/server/server.js");
const { DeviceStore } = await import("../src/server/auth.js");
const { ThreadManager } = await import("../src/threads/manager.js");
const { ThreadStore } = await import("../src/threads/store.js");
const { saveArchitecture } = await import("../src/registry/architecture.js");
const { saveLayer } = await import("../src/registry/layers.js");
const { ARCHITECTURE_TEMPLATES } = await import("../src/registry/schema/templates.js");
const { STACK_TEMPLATES } = await import("../src/registry/schema/stack-templates.js");
const { saveStack } = await import("../src/registry/stacks.js");
const { listGarryProjects, updateGarryProject } = await import("../src/project/store.js");
const { launchChromium } = await import("../src/shots/browser.js");
const { handset, hero, windowed } = await import("./readme-frame.js");
type Scheme = "light" | "dark";
const SCHEMES: Scheme[] = ["light", "dark"];
/** the dashboard's window, in CSS pixels; pictures are taken at twice that for sharp text */
const WIDTH = 1280;

const until = async (f: () => boolean, ms = 10_000) => {
  const end = Date.now() + ms;
  while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
};

// the demo project: a shop with agents in every state
const repo = join(home, "shop");
execFileSync("git", ["init", "-q", repo]);
const FILES: Record<string, string> = {
  "README.md": "# shop\n",
  "CHANGELOG.md": "# Changelog\n\n## 2.4.0\n\n- The spring sale\n",
  "docs/release-notes.md": "# Winter sale\n\n- 15% off boots\n",
  "src/cart/QuickCart.tsx": "export const QuickCart = () => null;\n",
  "src/product/ProductPage.tsx": "export const ProductPage = () => null;\n",
};
for (const [file, body] of Object.entries(FILES)) {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), body);
}
execFileSync("git", ["-C", repo, "add", "-A"]);
execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"]);
listGarryProjects();
updateGarryProject("default", { name: "Acme Shop" });
const threads = new ThreadManager(new ThreadStore(process.env.GARRY_HOME!));
const project = threads.store.addProject(repo, "shop");

const registry = join(home, "registry");
cpSync(fileURLToPath(new URL("../testdata/registry/frontend", import.meta.url)), registry, { recursive: true });
saveArchitecture(registry, ARCHITECTURE_TEMPLATES.find((t) => t.id === "aws-serverless")!.architecture);
const { title, description, technologies } = STACK_TEMPLATES.find((t) => t.name === "microfrontends")!;
saveStack(registry, { name: "shop-frontends", title, description, technologies });
saveLayer(registry, { level: "project" }, { notes: "Write in British English. Run the tests before you finish." });
saveLayer(registry, { level: "repo", name: "shop" }, { notes: "Shop ships every Friday: keep changes small." });

const devices = new DeviceStore(join(home, "devices.json"));
const server = createGarryServer(
  { registry, skills: fileURLToPath(new URL("../skills", import.meta.url)), routing: join(home, "none.json"), threads, ui },
  devices,
);
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const post = async (path: string, body: unknown) =>
  (await (await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json()) as Record<
    string,
    string
  >;

// What the agents did, spread over the last hour: an agent's turn here takes a moment, a real one minutes.
const minAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const spread = (id: string, from: number, to: number) => {
  const dir = join(process.env.GARRY_HOME!, "threads", id);
  const events = readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n");
  const at = (i: number) => minAgo(from - ((from - to) * i) / Math.max(1, events.length - 1));
  writeFileSync(join(dir, "events.jsonl"), events.map((line, i) => JSON.stringify({ ...JSON.parse(line), at: at(i) })).join("\n") + "\n");
  threads.store.save({ ...threads.store.get(id)!, createdAt: minAgo(from), updatedAt: minAgo(to) });
};
const run = async (task: string, from: number, to: number) => {
  const t = threads.create(project.id, task);
  await until(() => !threads.isRunning(t.id));
  spread(t.id, from, to);
  return t.id;
};
const ready = await run("Write the release notes for the spring sale", 55, 41);
const pair = await post("/api/pairs", { projectId: project.id, task: "Move the cart to its own service" });
const reviewer = () => threads.store.threads(project.id).find((t) => t.sharesWith === pair.writer);
await until(() => !!reviewer() && !threads.isRunning(reviewer()!.id) && threads.store.events(reviewer()!.id).some((e) => e.type === "turn_end"));
spread(pair.writer, 48, 30);
spread(reviewer()!.id, 30, 22);
await run("Plan the summer sale", 36, 24);
await run("Add a buy button to the product page", 20, 9);
await run("Fix the search prices", 13, 6);
const busy = threads.create(project.id, "Add a checkout page with a quick cart");
await until(() => threads.store.events(busy.id).filter((e) => e.type === "tool").length >= 3);
spread(busy.id, 8, 1);
// something said to Garry: one runs, one waits
for (const text of ["Tidy up the cart service", "Then rename the checkout buttons to match the design"]) await post("/api/garry/queue", { text });
await new Promise((r) => setTimeout(r, 1500));

const browser = await launchChromium();
try {
  // the iPhone app first (the picture at the top needs it), paired the way a phone pairs
  const phones: Partial<Record<Scheme, Buffer>> = {};
  if (existsSync(join(phoneApp, "index.html"))) {
    const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".ttf": "font/ttf" };
    const statics = createServer((req, res) => {
      const file = join(phoneApp, normalize(new URL(req.url ?? "/", "http://x").pathname).replace(/^(\.\.[/\\])+/, ""));
      const hit = file.startsWith(phoneApp) && existsSync(file) && extname(file) ? file : join(phoneApp, "index.html");
      res.writeHead(200, { "content-type": types[extname(hit)] ?? "application/octet-stream" });
      res.end(readFileSync(hit));
    });
    await new Promise<void>((r) => statics.listen(0, "127.0.0.1", r));
    const appUrl = `http://127.0.0.1:${(statics.address() as AddressInfo).port}`;
    process.env.GARRY_UI_ORIGINS = appUrl;
    const paired = devices.pair(devices.createCode().code, "README iPhone");
    if ("error" in paired) throw new Error(paired.error);
    for (const scheme of SCHEMES) {
      const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, colorScheme: scheme });
      await phone.addInitScript(
        (c) => localStorage.setItem("garry.connection", c),
        JSON.stringify({ baseUrl: base, token: paired.token, deviceId: paired.device.id }),
      );
      await phone.goto(appUrl);
      await phone.getByText("Needs you").first().waitFor({ timeout: 20_000 });
      await phone.waitForTimeout(1200);
      phones[scheme] = await phone.screenshot();
      await handset(browser, phones[scheme]!, scheme, join(out, `iphone-${scheme}.png`));
      console.log(`ok   iphone-${scheme}.png`);
      await phone.close();
    }
    statics.close();
  } else console.log("skip the iPhone app and the picture at the top: pnpm -C garry-mobile export:web first");

  const page = await browser.newPage({ viewport: { width: WIDTH, height: 800 }, deviceScaleFactor: 2 });
  const open = async (path: string, ready: string, scrollTo?: string) => {
    await page.goto(`${base}${path}`);
    await page.locator(ready).first().waitFor({ timeout: 15_000 });
    // what the picture is about, at the top of the window
    if (scrollTo)
      await page
        .locator(scrollTo)
        .first()
        .evaluate((el) => (el.scrollIntoView({ block: "start" }), window.scrollBy(0, -72)));
    await page.waitForTimeout(900);
    return page.screenshot();
  };
  const shoot = async (name: string, path: string, ready: string, scrollTo?: string) => {
    await windowed(browser, await open(path, ready, scrollTo), "light", WIDTH, join(out, `${name}.png`));
    console.log(`ok   ${name}.png`);
  };
  for (const scheme of SCHEMES) {
    await page.emulateMedia({ colorScheme: scheme });
    const live = await open("/live", '[role="option"]');
    await windowed(browser, live, scheme, WIDTH, join(out, `live-${scheme}.png`));
    console.log(`ok   live-${scheme}.png`);
    if (phones[scheme]) {
      await hero(browser, live, phones[scheme]!, scheme, join(out, `hero-${scheme}.png`));
      console.log(`ok   hero-${scheme}.png`);
    }
    await page.goto(`${base}/architecture`);
    await page.locator(".react-flow__node").first().waitFor();
    // only the board: Garry's field, the map and the zoom buttons would sit on top of it
    await page.addStyleTag({ content: ".garryBar, .react-flow__minimap, .react-flow__controls { display: none !important; }" });
    await page.waitForTimeout(900);
    const clip = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".react-flow__node")].map((n) => n.getBoundingClientRect());
      const [left, top] = [Math.min(...boxes.map((b) => b.left)) - 32, Math.min(...boxes.map((b) => b.top)) - 32];
      return { x: left, y: top, width: Math.max(...boxes.map((b) => b.right)) + 32 - left, height: Math.max(...boxes.map((b) => b.bottom)) + 32 - top };
    });
    await page.screenshot({ path: join(out, `architecture-board-${scheme}.png`), clip });
    console.log(`ok   architecture-board-${scheme}.png`);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await shoot("dashboard", "/", "canvas[data-garry-crawl]");
  await shoot("build", "/build", "textarea");
  await shoot("thread", `/build/${ready}`, "text=release notes for the spring sale are in");
  await shoot("pipeline", "/build?view=pipeline&feature=FEAT-123", "[data-crew]");
  await shoot("architecture", "/architecture", ".react-flow__node");
  await shoot("stacks", "/stacks", "h1");
  await shoot("layers", "/layers", '[role="radiogroup"]');
  await shoot("routing", "/routing", "h1");
  await shoot("settings", "/settings", "h1");
  await page.close();
} finally {
  await browser.close();
  threads.stop(busy.id);
  server.close();
}
process.exit(0);
