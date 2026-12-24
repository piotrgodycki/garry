#!/usr/bin/env node
// A stand-in for the claude command in tests: prints the same stream-json
// shapes, appends the prompt to NOTES.md in the working directory, and reports
// --resume so the test can check that follow-ups continue the session.
import { appendFileSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
const prompt = args[args.indexOf("-p") + 1] ?? "";
const resume = args.includes("--resume") ? args[args.indexOf("--resume") + 1] : null;
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
// GARRY_FAKE_ARGS: a file the test reads to see what the agent was given (system prompt, extra folders, model, where it ran)
if (process.env.GARRY_FAKE_ARGS) {
  const at = args.indexOf("--add-dir");
  const dirs = [];
  for (let i = at + 1; at >= 0 && i < args.length && !args[i].startsWith("--"); i++) dirs.push(args[i]);
  appendFileSync(
    process.env.GARRY_FAKE_ARGS,
    JSON.stringify({
      system: args[args.indexOf("--append-system-prompt") + 1],
      dirs,
      model: args.includes("--model") ? args[args.indexOf("--model") + 1] : null,
      allowed: (args[args.indexOf("--allowedTools") + 1] ?? "").split(","),
      disallowed: (args[args.indexOf("--disallowedTools") + 1] ?? "").split(","),
      mode: args[args.indexOf("--permission-mode") + 1],
      budget: args.includes("--max-budget-usd") ? args[args.indexOf("--max-budget-usd") + 1] : null,
      effort: args.includes("--effort") ? args[args.indexOf("--effort") + 1] : null,
      env: Object.keys(process.env).filter((k) => /TOKEN|API_KEY/.test(k)),
      cwd: process.cwd(),
    }) + "\n",
  );
}

if (prompt.includes("SLOW")) await new Promise((r) => setTimeout(r, 30000));
// like Claude Code, an API key in the environment wins over the plan
out({ type: "system", subtype: "init", session_id: resume ?? "fake-session-1", apiKeySource: process.env.ANTHROPIC_API_KEY ? "ANTHROPIC_API_KEY" : "none" });
// LIMIT: the plan's usage limit was reached before anything was done
if (prompt.includes("LIMIT")) {
  out({
    type: "result",
    subtype: "success",
    is_error: true,
    api_error_status: 429,
    result: "You've hit your session limit · resets 3:00pm",
    total_cost_usd: 0,
    session_id: resume ?? "fake-session-1",
  });
  process.exit(0);
}
out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Write", input: { file_path: "NOTES.md" } }] } });
// BUSY keeps working after its first tool, so what it is doing can be seen
if (prompt.includes("BUSY")) await new Promise((r) => setTimeout(r, 30000));
appendFileSync("NOTES.md", `${prompt}\n`);
out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "File written" }] } });
// ASK ends the turn with a question to the person; FAIL ends it with an error
// a reviewer in a pair: approves once the writer has fixed what it asked for N-1 times
// (PAIR<N> in the writer's task, which is the first line of NOTES.md)
const review = () => {
  const notes = readFileSync("NOTES.md", "utf8");
  const needed = Number(/PAIR(\d)/.exec(notes)?.[1] ?? 1);
  const fixes = (notes.match(/The reviewer asks for these changes/g) ?? []).length;
  return fixes >= needed - 1 ? "APPROVED\nLooks complete." : `CHANGES\n- rename the button (round ${fixes + 1})`;
};
const text = prompt.startsWith("[review]")
  ? review()
  : prompt.includes("MIDASK")
    ? "Which color? I will wait.\nHere is what I did so far.\nGARRY: ask Which color should the button be"
    : prompt.includes("RHETORICAL")
      ? "Done. Want more? Just say so. Is that ok?\nGARRY: done"
      : prompt.includes("APPROVE")
        ? "I can drop the old table.\nGARRY: approve drop the legacy orders table"
        : prompt.includes("ASK")
          ? "I added the button.\nShould it be red or blue?"
          : resume
            ? `resumed ${resume}`
            : "wrote NOTES.md";
out({ type: "assistant", message: { content: [{ type: "text", text }] } });
const failed = prompt.includes("FAIL");
out({ type: "result", subtype: failed ? "error_during_execution" : "success", is_error: failed, total_cost_usd: 0.01, session_id: resume ?? "fake-session-1" });
