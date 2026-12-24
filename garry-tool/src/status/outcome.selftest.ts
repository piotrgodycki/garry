/**
 * How a turn ends: done, a question, or a request for a person's yes, said by the agent on its
 * last line (GARRY: done | ask | approve) and read by everything that waits for a person.
 * Run with: pnpm -C garry-tool test:outcome
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";

const home = mkdtempSync(join(tmpdir(), "garry-outcome-"));
process.env.GARRY_HOME = join(home, ".garry");
process.env.GARRY_NO_GH = "1";
process.env.GARRY_CLAUDE_BIN = fileURLToPath(new URL("../threads/testdata/fake-claude.mjs", import.meta.url));

const { turnOutcome, withoutMarker } = await import("./outcome.js");
const { asksSomething, threadState } = await import("./status.js");
const { laneOf, liveView } = await import("./live.js");
const { SYSTEM } = await import("../threads/agent.js");
const { ThreadManager } = await import("../threads/manager.js");
const { ThreadStore } = await import("../threads/store.js");
const { Teams, outcome } = await import("../garry/teams.js");
const { createGarryServer } = await import("../server/server.js");
const { DeviceStore } = await import("../server/auth.js");

let failed = 0;
const expect = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  if (!ok) failed++;
};
const until = async (f: () => boolean, ms = 15_000) => {
  const end = Date.now() + ms;
  while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  return f();
};

// reading the last line
const o = (text: string) => turnOutcome(text);
expect("done", o("I added the button.\nGARRY: done").kind === "done");
expect(
  "a question, in the agent's words",
  o("Two options.\nGARRY: ask Should the button be red or blue?").kind === "ask" && o("x\nGARRY: ask Red or blue?").detail === "Red or blue?",
);
expect(
  "a request for a yes names the action",
  o("x\nGARRY: approve drop the legacy orders table").kind === "approve" && o("x\nGARRY: approve drop the table").detail === "drop the table",
);
expect(
  "bold, backticks and a colon are still the marker",
  o("x\n**GARRY: ask** Which one?").kind === "ask" && o("x\n`GARRY: done`").kind === "done" && o("x\nGARRY: approve: add zod").detail === "add zod",
);
expect("only the last line counts", o("GARRY: ask Which one?\nNever mind, I picked one.").kind === "none");
expect("an empty question or action is no marker", o("x\nGARRY: ask").kind === "none" && o("x\nGARRY: approve  ").kind === "none");
expect("the marker is not shown as part of the answer", withoutMarker("I added it.\n\nGARRY: done") === "I added it." && withoutMarker("Plain.") === "Plain.");

// what waits for a person
expect(
  "a question anywhere stops the work once the agent says so",
  asksSomething("Which color? I will wait.\nHere is what I did so far.\nGARRY: ask Which color should the button be"),
);
expect("a rhetorical question does not, once the agent says it is done", !asksSomething("Done. Want more? Just say so. Is that ok?\nGARRY: done"));
expect(
  "without a marker, a question on the last line still stops it",
  asksSomething("I added the button.\nShould it be red or blue?") && !asksSomething("I added the button."),
);
expect("a request for a yes waits for a person too", asksSomething("x\nGARRY: approve drop the table"));
expect("agents are told to end with the marker", SYSTEM.includes("GARRY: done") && SYSTEM.includes("GARRY: ask") && SYSTEM.includes("GARRY: approve"));

// end to end with the stand-in
const repo = join(home, "shop");
execFileSync("git", ["init", "-q", repo]);
writeFileSync(join(repo, "README.md"), "# shop\n");
execFileSync("git", ["-C", repo, "add", "-A"]);
execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"]);
const threads = new ThreadManager(new ThreadStore(process.env.GARRY_HOME!));
const shop = threads.store.addProject(repo, "Shop");
threads.store.saveSettings(shop.id, { maxAgents: 0 });
const events = (id: string) => threads.store.events(id);
const state = (id: string) => threadState(threads.store.get(id)!, events(id), threads.isRunning(id));
const idle = (id: string) => until(() => !threads.isRunning(id));

const mid = threads.create(shop.id, "MIDASK the color");
await idle(mid.id);
expect(
  "a marked question needs you, with the question as the reason",
  state(mid.id)?.state === "needs-you" && state(mid.id)?.detail === "Which color should the button be",
  JSON.stringify(state(mid.id)),
);
expect("a pair or a chain waits on it", outcome(events(mid.id)).result === "asks");

const rhet = threads.create(shop.id, "RHETORICAL work");
await idle(rhet.id);
expect("a turn marked done is ready although it ends with a question mark", state(rhet.id)?.state === "done" && outcome(events(rhet.id)).result === "done");

const want = threads.create(shop.id, "APPROVE the cleanup");
await idle(want.id);
const ws = state(want.id);
expect("a request for a yes needs you, and says for what", ws?.state === "needs-you" && ws.approval === "drop the legacy orders table", JSON.stringify(ws));
const lane = laneOf(threads.store.get(want.id)!, "Shop", events(want.id), false);
expect("Live shows it as waiting", lane.state === "wait");
const view = liveView(threads, new Set([want.id]), new Date(0));
expect(
  "and asks for the yes, not for an answer",
  view.needsYou[0]?.kind === "approval" && view.needsYou[0].text === "drop the legacy orders table",
  JSON.stringify(view.needsYou[0]),
);

// a chain stops at the step that wants a yes
const teams = new Teams(threads);
const chain = teams.startChain(shop.id, ["APPROVE first", "second"], "Chain");
await until(() => teams.chains().find((c) => c.id === chain.id)?.status === "needs-you");
const c = teams.chains().find((x) => x.id === chain.id)!;
expect("a chain waits at the step that wants a yes", c.status === "needs-you" && c.steps[1].status === "waiting", JSON.stringify(c.steps.map((s) => s.status)));
teams.close();

// the yes or the no, over HTTP
const devices = new DeviceStore(join(home, "devices.json"));
const server = createGarryServer({ registry: join(home, "none"), skills: join(home, "none"), routing: join(home, "none"), threads }, devices);
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const post = async (path: string, body: unknown) => {
  const res = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
expect("a yes for work that asked for none is refused", (await post(`/api/threads/${rhet.id}/approval`, { approve: true })).status === 409);
expect("it has to be a yes or a no", (await post(`/api/threads/${want.id}/approval`, {})).status === 400);
const yes = await post(`/api/threads/${want.id}/approval`, { approve: true });
expect("a yes is accepted", yes.status === 200, JSON.stringify(yes.body));
await idle(want.id);
const we = events(want.id);
const record = we.find((e) => e.type === "approval");
expect(
  "the yes is on the record with the action it was for",
  record?.type === "approval" && record.approved && record.request === "drop the legacy orders table",
);
expect(
  "the agent is told to go ahead, in the same session",
  we.some((e) => e.type === "user" && e.text.startsWith("Approved: go ahead with drop the legacy orders table")) &&
    we.some((e) => e.type === "text" && e.text === "resumed fake-session-1"),
);
const decline = threads.create(shop.id, "APPROVE the other cleanup");
await idle(decline.id);
const no = await post(`/api/threads/${decline.id}/approval`, { approve: false, note: "keep the table, archive it" });
await idle(decline.id);
const de = events(decline.id);
expect(
  "a no is on the record too, and the agent hears the reason",
  no.status === 200 &&
    de.some((e) => e.type === "approval" && !e.approved) &&
    de.some((e) => e.type === "user" && e.text.startsWith("Declined: do not drop the legacy orders table") && e.text.includes("keep the table, archive it")),
);
server.close();

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
