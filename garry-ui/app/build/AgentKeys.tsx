import { useEffect, useState } from "react";
import type { AgentKeys, Project } from "garry-client";
import { client } from "../lib/client";
import styles from "./build.module.css";

const problems = (k: AgentKeys) => [...k.refused.map((r) => `${r.name} is refused: ${r.why}.`), ...k.warnings.map((w) => `${w}.`)];

/** The test keys (.env.agents) a repository's agents and checks get: names only, never a value. */
export default function AgentKeysPanel({ projectId }: { projectId: string }) {
  const [keys, setKeys] = useState<AgentKeys | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setKeys(null);
    setError(null);
    client.agentKeys(projectId).then(
      (k) => alive && setKeys(k),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [projectId]);
  if (!keys) return null;

  const setUp = async () => {
    setBusy(true);
    setError(null);
    try {
      setKeys(await client.setUpAgentKeys(projectId));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.field} role="group" aria-label="test keys for agents">
      <span className="fieldLabel">Test keys for agents</span>
      {keys.exists ? (
        <span>{keys.names.length ? keys.names.join(", ") : "No keys in .env.agents yet: fill it in, in the repository's folder."}</span>
      ) : (
        <div className={styles.row}>
          <button type="button" className="btn btnSm" disabled={busy} onClick={() => void setUp()}>
            {busy ? "Making" : "Make .env.agents"}
          </button>
        </div>
      )}
      {problems(keys).map((p) => (
        <span key={p} style={{ color: "var(--danger)" }}>
          {p}
        </span>
      ))}
      {error && <span className="badge danger">{error}</span>}
      <span className={styles.meta} style={{ whiteSpace: "normal" }}>
        {keys.exists
          ? "Agents and checks get only these, and no other secret. Agents can see them: test accounts only."
          : "A file for test keys only, kept out of Git. With it, agents and checks get those keys and no other secret."}
      </span>
    </div>
  );
}

/** Says on Build what is wrong with a repository's test keys, so nobody has to open the settings to learn it. */
export function AgentKeysNotice({ projects }: { projects: Project[] }) {
  const [found, setFound] = useState<Record<string, string[]>>({});
  const ids = projects.map((p) => p.id).join();

  useEffect(() => {
    let alive = true;
    for (const p of projects)
      client.agentKeys(p.id).then(
        (k) => alive && setFound((f) => ({ ...f, [p.id]: problems(k) })),
        () => undefined,
      );
    return () => {
      alive = false;
    };
    // the list of repositories is what matters, not the array it came in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const wrong = projects.filter((p) => found[p.id]?.length);
  if (!wrong.length) return null;
  return (
    <div className="notice" role="status" aria-label="test keys to look at" style={{ marginBottom: 16 }}>
      <div style={{ display: "grid", gap: 8, flex: 1 }}>
        {wrong.map((p) => (
          <div key={p.id}>
            <b>{p.name}</b>, test keys for agents:
            {found[p.id].map((x) => (
              <div key={x}>{x}</div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
