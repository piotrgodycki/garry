import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { GarryError, type Project, type ReviewDue } from "garry-client";
import { client } from "../lib/client";
import styles from "./build.module.css";

/**
 * Says that a repository's full quality review is due. Garry never starts it:
 * the button does, so nothing of the plan's limit is used until a person asks.
 */
export default function ReviewDueNotice({ projects }: { projects: Project[] }) {
  const navigate = useNavigate();
  const [due, setDue] = useState<Record<string, ReviewDue>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ids = projects.map((p) => p.id).join();

  useEffect(() => {
    let alive = true;
    for (const p of projects)
      client.reviewDue(p.id).then(
        (r) => alive && setDue((d) => ({ ...d, [p.id]: r })),
        () => undefined,
      );
    return () => {
      alive = false;
    };
    // the list of repositories is what matters, not the array it came in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const waiting = projects.filter((p) => due[p.id]?.due);
  if (!waiting.length) return null;

  const start = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      const t = await client.startReview(id);
      navigate(`/build/${t.id}`);
    } catch (e) {
      setError(e instanceof GarryError ? e.message : String(e));
      setBusy(null);
    }
  };

  return (
    <div className="notice" role="status" aria-label="quality reviews that are due" style={{ marginBottom: 16 }}>
      <div style={{ display: "grid", gap: 8, flex: 1 }}>
        {waiting.map((p) => {
          const last = due[p.id].last;
          return (
            <div key={p.id} className={styles.row}>
              <div style={{ flex: 1 }}>
                <b>{p.name}</b>: the quality review is due. {last ? `The last one was started on ${last.slice(0, 10)}.` : "It was never reviewed."}
              </div>
              <button className="btn btnSm" disabled={busy !== null} onClick={() => void start(p.id)}>
                {busy === p.id ? "Starting" : "Start the review"}
              </button>
            </div>
          );
        })}
        {error && <div className={styles.meta}>{error}</div>}
        <div className={styles.meta}>An agent reviews the whole repository and changes no code. Garry never starts this by itself.</div>
      </div>
    </div>
  );
}
