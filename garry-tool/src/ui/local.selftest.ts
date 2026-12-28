/**
 * Browser test of a project that is only on this computer: accept work, hand over a conflict, publish
 * a version, against a stand-in for Claude Code and for GitHub.
 * Run with: pnpm -C garry-tool test:local-ui (LOCAL_SHOTS=<folder> keeps pictures)
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";

const home = mkdtempSync(join(tmpdir(), "garry-local-ui-"));
const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(process.env.HOME ?? "", ".cache", "ms-playwright");
if (existsSync(browsers)) process.env.PLAYWRIGHT_BROWSERS_PATH = browsers;
process.env.HOME = home;
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_GITHUB_TOKEN = "ghp_" + "e".repeat(36);
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("../threads/testdata/fake-claude.mjs", import.meta.url));
const remotes = join(home, "remotes");
writeFileSync(join(home, ".gitconfig"), `[user]\n\tname = t\n\temail = t@example.com\n[url "file://${remotes}/"]\n\tinsteadOf = https://github.com/\n`);
const ui = fileURLToPath(new URL("../../../garry-ui/dist", import.meta.url));
if (!existsSync(join(ui, "index.html"))) {
  console.error(`the dashboard is not built (${ui}); run pnpm -C garry-ui build first`);
  process.exit(1);
}

const bareRepo = (name: string) => execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(remotes, "octo", `${name}.git`)]);
const github = createServer((req, res) => {
  const send = (code: number, body: unknown) => (res.writeHead(code, { "content-type": "application/json" }), res.end(JSON.stringify(body)));
  if (req.url === "/user") return send(200, { login: "octo" });
  if (req.url === "/repos/octo/mine") return send(200, { default_branch: "main" });
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    if (req.method !== "POST" || req.url !== "/user/repos") return send(404, {});
    const { name } = JSON.parse(raw) as { name: string };
    bareRepo(name);
    send(201, { name, html_url: `https://github.com/octo/${name}`, owner: { login: "octo" } });
  });
});
await new Promise<void>((r) => github.listen(0, "127.0.0.1", r));
process.env.GARRY_GITHUB_API = `http://127.0.0.1:${(github.address() as AddressInfo).port}`;

const { createGarryServer } = await import("../server/server.js");
const { ThreadManager } = await import("../threads/manager.js");
const { ThreadStore } = await import("../threads/store.js");
const { git } = await import("../threads/git.js");
const { createLocalProject } = await import("../local/create.js");
const { launchChromium } = await import("../shots/browser.js");

let failed = 0;
const expect = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  if (!ok) failed++;
};
const store = new ThreadStore();
const threads = new ThreadManager(store);
const p = createLocalProject(store, { name: "Booking", kind: "fullstack", about: "A booking page for a hairdresser." }).project;
const blog = createLocalProject(store, { name: "Blog", kind: "website" }).project;
store.saveSettings(p.id, { gate: "true" });
const job = async (prompt: string, text: string, commit = true) => {
  const t = threads.create(p.id, prompt);
  while (threads.isRunning(t.id)) await new Promise((r) => setTimeout(r, 50));
  execFileSync("rm", ["-f", join(t.worktree, "NOTES.md")]);
  writeFileSync(join(t.worktree, "times.txt"), text);
  return commit ? threads.commit(t.id, prompt) : t;
};
await job("Show free times", "9:00\n");
const second = await job("Show times by hairdresser", "Ann 9:00\n", false);

const server = createGarryServer({ registry: join(home, "registry"), skills: join(home, "none"), routing: join(home, "none.json"), threads, ui });
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const browser = await launchChromium();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: process.env.LOCAL_SHOTS ? 2 : 1 });
  page.setDefaultTimeout(15_000);
  const shot = (name: string) =>
    process.env.LOCAL_SHOTS ? page.screenshot({ path: join(process.env.LOCAL_SHOTS, `${name}.png`), fullPage: true }) : undefined;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(`${base}/build`);
  await page.getByRole("link", { name: /Show free times: Committed, accept it next/ }).click();
  const accept = page.getByRole("button", { name: "Accept into the project" });
  await accept.waitFor();
  expect("there is no pull request to open yet", (await page.getByRole("button", { name: "Open pull request" }).count()) === 0);
  await shot("accept");
  await accept.click();
  await page.getByText("Accepted into the project").waitFor();
  expect("one click puts the work into the project's folder", readFileSync(join(p.path, "times.txt"), "utf8") === "9:00\n");

  await page.goto(`${base}/build/${second.id}`);
  const accept2 = page.getByRole("button", { name: "Accept into the project" });
  await accept2.waitFor();
  expect("work that is not committed cannot be accepted", await accept2.isDisabled());
  await page.getByRole("button", { name: "Commit", exact: true }).click();
  await accept2.and(page.locator(":enabled")).click();
  await page.getByText(/Not accepted: .*times\.txt/).waitFor();
  await shot("conflict");
  await page.getByRole("button", { name: "Let the agent settle it" }).click();
  await page
    .getByText(/both change the same lines/)
    .first()
    .waitFor();
  while (threads.isRunning(second.id)) await new Promise((r) => setTimeout(r, 50));
  expect("a conflict is handed to the agent", /<<<<<<< /.test(readFileSync(join(second.worktree, "times.txt"), "utf8")));

  await page.goto(`${base}/build`);
  const local = page.getByRole("region", { name: "Only on this computer" });
  await local.getByRole("button", { name: "Publish to GitHub" }).first().click();
  const box = local.getByRole("group", { name: "publish Booking" });
  await box.getByText("not run on this version yet").waitFor();
  expect("it says what is not in this version", (await box.innerText()).includes("Show times by hairdresser"));
  await box.getByRole("button", { name: "Run the checks" }).click();
  await box.getByText("Passed").waitFor();
  await shot("publish");
  await box.getByRole("button", { name: "Publish this version" }).click();
  await local.getByRole("link", { name: "octo/booking" }).waitFor();
  expect(
    "published: that version is on GitHub",
    git(join(remotes, "octo", "booking.git"), ["rev-parse", "main"]) === git(p.path, ["rev-parse", "HEAD"]) && !store.project(p.id)!.local,
  );
  await page.goto(`${base}/build/${second.id}`);
  await page.getByRole("button", { name: "Open pull request" }).waitFor();
  expect("and from then on work is a pull request", (await page.getByRole("button", { name: "Accept into the project" }).count()) === 0);

  // --- the wizard, all the way to the first job ---
  await page.goto(`${base}/build`);
  await page.getByRole("link", { name: "New project", exact: true }).click();
  const wizard = page.getByRole("region", { name: "New project" });
  await wizard.getByRole("button", { name: /^A new project/ }).click();
  const structure = wizard.getByRole("region", { name: "Structure" });
  await wizard.getByRole("radio", { name: /^Microfrontends/ }).click();
  expect("the kind decides the structure, shown before anything is made", (await structure.innerText()).includes("apps/shell"));
  await wizard.getByRole("radio", { name: /^Something else/ }).click();
  expect("something else leaves it to the first job", !(await structure.innerText()).includes("apps/") && (await structure.innerText()).includes("first job"));
  await wizard.getByRole("radio", { name: /^API or backend/ }).click();
  await shot("wizard-kind");
  await wizard.getByRole("button", { name: "Next" }).click();
  expect("it cannot be made without a name", await wizard.getByRole("button", { name: "Create the project" }).isDisabled());
  await wizard.getByRole("textbox", { name: "Name" }).fill("Booking");
  await wizard.getByRole("textbox", { name: "What is it?" }).fill("An API for bookings.");
  await wizard.getByRole("radio", { name: "Python with FastAPI" }).check();
  await wizard.getByRole("checkbox", { name: /^A database/ }).check();
  await shot("wizard-details");
  await wizard.getByRole("button", { name: "Create the project" }).click();
  await wizard.getByText(/is not empty/).waitFor();
  expect("a folder that is taken is said on the spot, the answers kept", (await wizard.getByRole("textbox", { name: "What is it?" }).inputValue()) !== "");
  await wizard.getByRole("textbox", { name: "Name" }).fill("Booking API");
  await wizard.getByRole("button", { name: "Create the project" }).click();
  const first = wizard.getByRole("textbox", { name: "First job" });
  await first.waitFor();
  const agents = readFileSync(join(home, "Garry", "booking-api", "AGENTS.md"), "utf8");
  expect(
    "the answers are in what every agent reads",
    ["src/routes", "FastAPI", "PostgreSQL", "An API for bookings."].every((x) => agents.includes(x)),
    agents,
  );
  expect("and the first job is about it", (await first.inputValue()).includes("An API for bookings."));
  await shot("wizard-job");
  await wizard.getByRole("button", { name: "Start the job" }).click();
  await page.getByRole("button", { name: "Accept into the project" }).waitFor();
  expect(
    "the job runs in the new project",
    store.threads().some((t) => store.project(t.projectId)?.name === "Booking API"),
  );
  await page.goto(`${base}/build?view=new`);
  await wizard.getByRole("link", { name: /^A project I already have/ }).click();
  await page.getByRole("region", { name: "Add a repository" }).waitFor();
  expect("an existing project is added as before", true);

  // into an empty repository of one's own
  bareRepo("mine");
  await page.goto(`${base}/build`);
  await local.getByRole("button", { name: "Publish to GitHub" }).first().click();
  const box2 = local.getByRole("group", { name: "publish Blog" });
  await box2.getByRole("radio", { name: "An empty repository I made" }).check();
  expect("nothing to publish to until it is named", await box2.getByRole("button", { name: "Publish this version" }).isDisabled());
  await box2.getByRole("textbox", { name: "your empty repository" }).fill("octo/mine");
  await box2.getByRole("button", { name: "Publish this version" }).click();
  await local.getByRole("link", { name: "octo/mine" }).waitFor();
  expect("or into an empty repository of yours", git(join(remotes, "octo", "mine.git"), ["rev-parse", "main"]) === git(blog.path, ["rev-parse", "HEAD"]));
  expect("no errors in the page", errors.length === 0, errors.join("; "));
} catch (e) {
  expect("the walk through goes to its end", false, String(e).slice(0, 1500));
} finally {
  await browser.close();
  server.closeAllConnections?.();
  server.close();
  github.close();
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
