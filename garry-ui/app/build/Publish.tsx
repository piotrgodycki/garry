import { useCallback, useEffect, useState } from "react";
import type { Project, PublishPreview } from "garry-client";
import { client } from "../lib/client";
import { confirmAction } from "../lib/desktop";
import Link from "../lib/router";
import { Icon } from "../icons";
import { Skeleton } from "../ui";
import jobs from "./jobs.module.css";
import styles from "./build.module.css";

/** Projects made on this computer: one line each, and the way to publish a version once it is good enough. */
export default function LocalProjects({ projects, onPublished }: { projects: Project[]; onPublished: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [done, setDone] = useState<{ name: string; url: string } | null>(null);
  const local = projects.filter((p) => p.local);
  if (!local.length && !done) return null;
  return (
    <section className={`card ${jobs.addRepo}`} aria-labelledby="local-projects">
      <h2 id="local-projects" className={jobs.cardTitle}>
        Only on this computer
      </h2>
      {local.map((p) => (
        <div key={p.id} style={{ display: "grid", gap: 12 }}>
          <div className={styles.row}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <b>{p.name}</b>
              <div className={styles.meta} title={p.path}>
                {p.path}
              </div>
            </div>
            <button className="btn" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
              {Icon.github}
              Publish to GitHub
            </button>
          </div>
          {open === p.id && (
            <Version
              project={p}
              onCancel={() => setOpen(null)}
              onPublished={(url) => {
                setOpen(null);
                setDone({ name: p.name, url });
                onPublished();
              }}
            />
          )}
        </div>
      ))}
      {done && (
        <p className={jobs.help} role="status">
          {done.name} is on GitHub:{" "}
          <a href={done.url} target="_blank" rel="noreferrer">
            {done.url.replace("https://github.com/", "")}
          </a>
          . From now on its changes are pull requests.
        </p>
      )}
    </section>
  );
}

function Version({ project, onPublished, onCancel }: { project: Project; onPublished: (url: string) => void; onCancel: () => void }) {
  const [v, setV] = useState<PublishPreview | null>(null);
  const [where, setWhere] = useState<"new" | "mine">("new");
  const [owner, setOwner] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [priv, setPriv] = useState(true);
  const [repo, setRepo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const said = (e: unknown) => setError(String((e as Error).message ?? e));

  const load = useCallback(() => client.publishPreview(project.id).then(setV, said), [project.id]);
  useEffect(() => void load(), [load]);
  // the checks run on the server; look until they are done
  useEffect(() => {
    if (!v?.checking) return;
    const t = setTimeout(() => void load(), 1000);
    return () => clearTimeout(t);
  }, [v, load]);

  if (!v)
    return error ? (
      <span className="badge danger" role="alert">
        {error}
      </span>
    ) : (
      <Skeleton rows={2} />
    );

  const newOwner = owner ?? v.create?.owner ?? "";
  const newName = name ?? v.create?.name ?? "";
  const target = v.remote ?? (where === "mine" ? repo.trim() : `${newOwner.trim()}/${newName.trim()}`);
  const green = !v.gate || v.check?.ok === true;
  const ready = v.connected && !v.refused && !v.checking && /[^/]\/[^/]/.test(target);

  const check = async () => {
    setError(null);
    try {
      await client.checkVersion(project.id);
      await load();
    } catch (e) {
      said(e);
    }
  };
  const publish = async () => {
    if (!(await confirmAction(`publish ${project.name} to ${target} on GitHub`))) return;
    setBusy(true);
    setError(null);
    try {
      const to = v.remote ? {} : where === "mine" ? { repo: target } : { create: { owner: newOwner.trim(), name: newName.trim(), private: priv } };
      const r = await client.publishProject(project.id, { confirmed: true, sha: v.sha, ...(green ? {} : { ignoreChecks: true }), ...to });
      onPublished(r.url);
    } catch (e) {
      said(e);
      // the version may have changed, or the repository may exist by now
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.pushBox} role="group" aria-label={`publish ${project.name}`}>
      {v.refused && <span className="badge danger">{v.refused}</span>}
      <dl className={styles.pushFacts}>
        <dt>Version</dt>
        <dd>
          <code>{v.sha.slice(0, 7)}</code> on {v.branch}
        </dd>
        <dt>Commits</dt>
        <dd className={styles.commits}>
          {v.commits.map((c) => (
            <div key={c.sha}>
              <code>{c.sha}</code> {c.subject}
            </div>
          ))}
          {v.total > v.commits.length && <div>and {v.total - v.commits.length} earlier ones</div>}
        </dd>
        <dt>Checks</dt>
        <dd>
          {!v.gate ? (
            "none set for this project"
          ) : v.checking ? (
            <span className="badge run">Running on this version</span>
          ) : v.check ? (
            <>
              <span className={v.check.ok ? "badge ok" : "badge danger"}>{v.check.ok ? "Passed" : "Failed"}</span> {v.check.seconds} s
              {!v.check.ok && <pre className={styles.checkOut}>{v.check.output}</pre>}
            </>
          ) : (
            "not run on this version yet"
          )}{" "}
          {v.gate && !v.checking && !v.check?.ok && (
            <button className="btn btnSm" onClick={() => void check()}>
              {v.check ? "Run them again" : "Run the checks"}
            </button>
          )}
        </dd>
        {v.waiting.length > 0 && (
          <>
            <dt>Not in it</dt>
            <dd>
              {v.waiting.map((w) => (
                <div key={w.id}>
                  <Link href={`/build/${w.id}`}>{w.title}</Link>
                </div>
              ))}
            </dd>
          </>
        )}
        {v.uncommitted && (
          <>
            <dt>Your edits</dt>
            <dd>The folder has changes that are not committed. They stay on this computer.</dd>
          </>
        )}
      </dl>

      {!v.connected ? (
        <p className={jobs.help}>
          <Link href="/settings#github">Connect GitHub</Link> to publish.
        </p>
      ) : v.remote ? (
        <p className={jobs.help}>Goes to {v.remote}, set up in an earlier try.</p>
      ) : (
        <fieldset className={styles.field}>
          <legend className="fieldLabel">Where to</legend>
          <label className={styles.check}>
            <input type="radio" name={`where-${project.id}`} checked={where === "new"} onChange={() => setWhere("new")} />A new repository, made by Garry
          </label>
          <label className={styles.check}>
            <input type="radio" name={`where-${project.id}`} checked={where === "mine"} onChange={() => setWhere("mine")} />
            An empty repository I made
          </label>
          {where === "new" ? (
            <>
              <div className={styles.githubFields}>
                <label>
                  <span className="fieldLabel">Owner</span>
                  <input className="input" aria-label="owner" value={newOwner} onChange={(e) => setOwner(e.target.value)} spellCheck={false} />
                </label>
                <span aria-hidden="true">/</span>
                <label>
                  <span className="fieldLabel">Name</span>
                  <input className="input" aria-label="repository name" value={newName} onChange={(e) => setName(e.target.value)} spellCheck={false} />
                </label>
              </div>
              <label className={styles.githubCheck}>
                <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} />
                Private
              </label>
            </>
          ) : (
            <label className={styles.field}>
              <span className="fieldLabel">Repository</span>
              <input
                className="input"
                aria-label="your empty repository"
                placeholder={`${v.create?.owner ?? "you"}/my-repository`}
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                spellCheck={false}
                autoCapitalize="off"
              />
              <span className={styles.wide}>Made without a README, a license or a .gitignore. Garry never overwrites what is in it.</span>
            </label>
          )}
        </fieldset>
      )}

      <div className={styles.row}>
        <button className={green ? "btn btnPrimary" : "btn btnDanger"} disabled={!ready || busy} onClick={() => void publish()}>
          {busy ? "Publishing…" : green ? "Publish this version" : v.check ? "Publish anyway (checks are red)" : "Publish without checks"}
        </button>
        <button className="btn" onClick={onCancel}>
          Not yet
        </button>
        {error && (
          <span className={styles.problem} role="alert">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
