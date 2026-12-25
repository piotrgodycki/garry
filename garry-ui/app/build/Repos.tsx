import { useState, type FormEvent } from "react";
import { GarryError, type Project } from "garry-client";
import { client } from "../lib/client";
import styles from "./build.module.css";

const said = (e: unknown) => (e instanceof GarryError ? e.message : String(e));

/**
 * The repositories Garry works in: add a folder that is already on this computer,
 * or take one off the list. Taking it off never touches the folder.
 */
export default function Repos({ projects, onChange }: { projects: Project[]; onChange: () => void }) {
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!path.trim() || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const p = await client.addProject(path.trim());
      setPath("");
      setNote({ ok: true, text: `Added ${p.name}` });
      onChange();
    } catch (err) {
      setNote({ ok: false, text: said(err) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p: Project) => {
    setBusy(true);
    setNote(null);
    try {
      const r = await client.removeProject(p.id);
      const kept = r.jobs ? ` Its ${r.jobs === 1 ? "job is" : `${r.jobs} jobs are`} kept and come back if you add the folder again.` : "";
      setNote({ ok: true, text: `${p.name} is off the list. The folder is untouched.${kept}` });
      onChange();
    } catch (err) {
      setNote({ ok: false, text: said(err) });
    } finally {
      setBusy(false);
      setAsking(null);
    }
  };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <form onSubmit={(e) => void add(e)} className={styles.row} aria-label="add a folder on this computer">
        <input
          className="input"
          style={{ flex: 1, minWidth: 220 }}
          aria-label="folder on this computer"
          placeholder="~/code/my-repository"
          value={path}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setPath(e.target.value)}
        />
        <button className="btn btnPrimary" type="submit" disabled={!path.trim() || busy}>
          Add the folder
        </button>
      </form>
      <div className={styles.meta}>The path of a folder on the computer running Garry. It must be a git repository.</div>
      {note && (
        <div className={styles.meta} role="status" style={note.ok ? undefined : { color: "var(--color-danger, #b42318)" }}>
          {note.text}
        </div>
      )}
      {projects.length > 0 && (
        <ul aria-label="repositories" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
          {projects.map((p) => (
            <li key={p.id} className={styles.row}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{p.name}</b>
                <div className={styles.meta} title={p.path}>
                  {p.path}
                </div>
              </div>
              {asking === p.id ? (
                <>
                  <button className="btn btnSm" disabled={busy} onClick={() => void remove(p)}>
                    Take {p.name} off the list
                  </button>
                  <button className="btn btnSm btnGhost" disabled={busy} onClick={() => setAsking(null)}>
                    Keep it
                  </button>
                </>
              ) : (
                <button className="btn btnSm btnGhost" disabled={busy} aria-label={`remove ${p.name}`} onClick={() => setAsking(p.id)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
