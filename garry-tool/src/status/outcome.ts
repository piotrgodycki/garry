/**
 * How an agent says its turn ended, on the last line of its answer:
 * GARRY: done, GARRY: ask <question>, or GARRY: approve <action>.
 * A turn without the line is read the old way, by whether it ends with a question.
 */

export type OutcomeKind = "done" | "ask" | "approve" | "none";

export interface TurnOutcome {
  kind: OutcomeKind;
  /** the question, or the action that waits for a yes */
  detail: string;
}

// markdown around the marker (bold, code, a quote) does not hide it
const MARK = /^[\s*`_>]*GARRY:\s*(done|ask|approve)\b[\s*`_:]*(.*?)[\s*`_]*$/i;

const lastLine = (text: string) =>
  text
    .trim()
    .split(/\n+/)
    .filter((l) => l.trim())
    .pop() ?? "";

export function turnOutcome(text: string): TurnOutcome {
  const m = MARK.exec(lastLine(text));
  if (!m) return { kind: "none", detail: "" };
  const kind = m[1].toLowerCase() as Exclude<OutcomeKind, "none">;
  const detail = m[2].trim();
  // a question or a request with nothing in it tells a person nothing: not a marker
  if (kind !== "done" && !detail) return { kind: "none", detail: "" };
  return { kind, detail };
}

/** The answer as a person reads it, without the marker line. */
export function withoutMarker(text: string): string {
  if (!MARK.test(lastLine(text))) return text;
  const lines = text.trimEnd().split("\n");
  lines.pop();
  return lines.join("\n").trimEnd();
}

/** What the agent is told about ending a turn. */
export const OUTCOME_RULES = [
  "End every turn with one last line that says how it ended, exactly in one of these forms:",
  "GARRY: done (the work you were asked for is finished);",
  "GARRY: ask <your question> (you need an answer from the person before you can go on; ask one clear question);",
  "GARRY: approve <the action> (the next step needs the person's yes first: deleting data or files you did not create, adding or upgrading a dependency, changing a contract, a public API or a database schema, or anything that cannot be undone. Name the action in a few words and do not take it until you are told it is approved).",
].join(" ");
