import { useCallback, useEffect, useRef, useState } from "react";
import type { GateId, PipelineRun } from "garry-client";
import { client } from "../../lib/client";
import { confirmAction } from "../../lib/desktop";
import styles from "./pipeline.module.css";

const GATE_NAME: Record<GateId, string> = { spec: "the spec", contracts: "the contract change", integrate: "integration" };

/**
 * The feature's run with agents. Without one the page shows a preview of the plan;
 * with one it shows where the run stands, and the gate that waits for a yes or a no.
 */
export default function RunPanel({ id, total, onChange }: { id: string; total: number; onChange: () => void }) {
  const [run, setRun] = useState<PipelineRun | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const seen = useRef("");

  const load = useCallback(async () => {
    try {
      const r = await client.featureRun(id);
      setRun(r.run);
      setLoaded(true);
      // the page's stream follows the run: restart it when the run starts, stops or moves on
      const key = r.run ? `${r.run.status}:${r.run.gate ?? ""}:${r.run.startedAt}` : "";
      if (key !== seen.current) {
        if (seen.current || key) onChange();
        seen.current = key;
      }
    } catch {
      setLoaded(true);
    }
  }, [id, onChange]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await what();
      setNote("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const start = () => act(() => client.startFeatureRun(id));
  const decide = async (gate: GateId, approve: boolean) => {
    if (approve && !(await confirmAction(`approve ${GATE_NAME[gate]}`))) return;
    await act(() => client.decideGate(id, gate, approve, note.trim() || undefined));
  };

  if (!loaded) return null;
  const done = run ? run.tasks.filter((t) => t.status === "done").length : 0;
  const gate = run?.status === "gate" ? run.gates.find((g) => g.id === run.gate) : undefined;
  const stuck = run?.tasks.find((t) => t.status === "needs-you" || t.status === "failed");
  const tail = run?.log
    .slice(-8)
    .map((l) => l.text)
    .join("\n");

  return (
    <section className={styles.run} data-state={run?.status ?? "none"} aria-label="Run with agents">
      {!run && (
        <>
          <div className={styles.runHead}>
            <strong>This is a preview of the plan</strong>
            <button className="btn btnPrimary" type="button" disabled={busy} onClick={() => void start()}>
              Run with agents
            </button>
          </div>
          <p className={styles.runText}>
            No agent has run yet. A run hands each task to Claude Code in the feature's workspace and stops for your yes after the spec, before a contract
            change is built on, and before integration.
          </p>
        </>
      )}
      {run?.status === "running" && (
        <div className={styles.runHead}>
          <span className="dot run" />
          <strong>
            Agents are working: task {Math.min(done + 1, total)} of {total}
          </strong>
        </div>
      )}
      {run && gate && (
        <>
          <div className={styles.runHead}>
            <strong>Waiting for your yes: {GATE_NAME[gate.id]}</strong>
            <span className="badge">
              {done} of {total} tasks done
            </span>
          </div>
          <p className={styles.runText}>
            {gate.title}
            {gate.status === "declined" ? ` You declined here${gate.note ? `: ${gate.note}` : "."}` : ""}
          </p>
          <div className={styles.runActions}>
            <input
              className="input"
              aria-label="note for this gate"
              placeholder="A note kept with your answer (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={busy}
            />
            <button className="btn btnPrimary" type="button" disabled={busy} onClick={() => void decide(gate.id, true)}>
              Approve
            </button>
            <button className="btn btnGhost" type="button" disabled={busy} onClick={() => void decide(gate.id, false)}>
              Decline
            </button>
          </div>
        </>
      )}
      {run?.status === "needs-you" && (
        <>
          <div className={styles.runHead}>
            <strong>
              {stuck ? `${stuck.stage}${stuck.service ? ` (${stuck.service})` : ""} ${stuck.status === "failed" ? "failed" : "needs you"}` : "The run stopped"}
            </strong>
            <button className="btn btnPrimary" type="button" disabled={busy} onClick={() => void start()}>
              Go on
            </button>
          </div>
          <p className={styles.runText}>{stuck?.said ?? "Look at the log below, then go on."}</p>
        </>
      )}
      {run?.status === "done" && (
        <div className={styles.runHead}>
          <strong>The run is complete</strong>
          <span className="badge ok">{total} tasks done</span>
        </div>
      )}
      {run && tail && <pre className={styles.runLog}>{tail}</pre>}
      {run && run.gates.some((g) => g.status === "approved") && (
        <p className={styles.runText}>
          {run.gates
            .filter((g) => g.status === "approved")
            .map((g) => `You approved ${GATE_NAME[g.id]}${g.note ? ` (${g.note})` : ""}`)
            .join(". ")}
          .
        </p>
      )}
      {error && (
        <p className={styles.runText} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
