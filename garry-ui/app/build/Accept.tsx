import { useState } from "react";
import { GarryError, type Thread } from "garry-client";
import { client } from "../lib/client";
import { confirmAction } from "../lib/desktop";
import styles from "./build.module.css";

/** Takes finished work into a project that is only on this computer, so the next job builds on it. */
export default function Accept({ thread, disabled, red, onChange }: { thread: Thread; disabled: boolean; red: boolean; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; conflict: boolean } | null>(null);

  const run = async (what: string, fn: () => Promise<unknown>) => {
    if (!(await confirmAction(what))) return;
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      await onChange();
    } catch (e) {
      const text = e instanceof GarryError ? e.message : String(e);
      setProblem({ text, conflict: /change the same lines/.test(text) });
    } finally {
      setBusy(false);
    }
  };

  if (thread.accepted) return <span className="badge ok">Accepted into the project</span>;
  return (
    <>
      <button
        className={red ? "btn btnDanger" : "btn"}
        disabled={disabled || busy || !thread.commit}
        onClick={() => void run("accept this work into the project", () => client.acceptThread(thread.id, red))}
      >
        {red ? "Accept anyway (checks are red)" : "Accept into the project"}
      </button>
      <span className={styles.wide}>Stays on this computer. The next job builds on what you accept.</span>
      {problem && (
        <div className={styles.pushBox} role="alert" style={{ flexBasis: "100%" }}>
          <span>{problem.conflict ? `Not accepted: ${problem.text}.` : problem.text}</span>
          {problem.conflict && (
            <div className={styles.row}>
              <button
                className="btn btnPrimary"
                disabled={busy}
                onClick={() => void run("let the agent settle the conflict", () => client.resolveConflicts(thread.id))}
              >
                Let the agent settle it
              </button>
              <span className={styles.wide}>You review the result and commit it.</span>
            </div>
          )}
        </div>
      )}
    </>
  );
}
