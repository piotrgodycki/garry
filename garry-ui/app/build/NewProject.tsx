import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import type { Project, ProjectKinds } from "garry-client";
import { client } from "../lib/client";
import { confirmAction } from "../lib/desktop";
import Link from "../lib/router";
import { ServerNotice, Skeleton } from "../ui";
import styles from "./newproject.module.css";

const STEPS = ["New or existing", "What you are making", "Details", "First job"];

/**
 * From nothing to an agent's first job. What the person is making decides the structure, shown
 * before anything is made; the project is a folder on this computer until it is published.
 */
export default function NewProject() {
  const navigate = useNavigate();
  const [offer, setOffer] = useState<ProjectKinds | null>(null);
  const [offline, setOffline] = useState(false);
  const [step, setStep] = useState(0);
  const [kindId, setKindId] = useState("");
  const [stack, setStack] = useState("");
  const [extras, setExtras] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [path, setPath] = useState("");
  const [made, setMade] = useState<Project | null>(null);
  const [job, setJob] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      void client.projectKinds().then(setOffer, () => {
        setOffline(true);
      }),
    [],
  );
  if (offline) return <ServerNotice />;
  if (!offer) return <Skeleton rows={3} />;

  const kind = offer.kinds.find((k) => k.id === kindId) ?? offer.kinds[0];
  const chosen = kind.stacks.find((s) => s.id === stack) ?? kind.stacks[0];
  const needs = offer.extras.filter((e) => kind.extras.includes(e.id));

  const act = async (what: string, fn: () => Promise<void>) => {
    if (!(await confirmAction(what))) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };
  const create = () =>
    act("make a new project on this computer", async () => {
      const r = await client.createProject({
        name: name.trim(),
        kind: kind.id,
        stack: chosen?.id,
        extras: extras.filter((e) => kind.extras.includes(e)),
        about: about.trim(),
        path: path.trim(),
      });
      setMade(r.project);
      setJob(r.job);
      setStep(3);
    });
  const start = () =>
    act("start new work in Garry", async () => {
      const t = await client.createThread(made!.id, job);
      navigate(`/build/${t.id}`);
    });
  const go = (to: number) => {
    setError(null);
    setStep(to);
  };

  return (
    <section className={`card ${styles.wizard}`} aria-label="New project">
      <ol className={styles.steps}>
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} data-past={i < step || undefined}>
            <span aria-hidden="true">{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <>
          <Head title="Is this a new project or one you already have?" text="Either way nothing goes to GitHub until you say so." />
          <div className={styles.two}>
            <button type="button" className={styles.big} onClick={() => go(1)}>
              <b>A new project</b>
              <span>Start from scratch. You say what you are making, Garry sets up the folder and its structure, and an agent gets the first job.</span>
            </button>
            <Link className={styles.big} href="/build?view=add">
              <b>A project I already have</b>
              <span>A folder on this computer, or a repository on GitHub. Agents work on their own copies of it.</span>
            </Link>
          </div>
        </>
      )}

      {step === 1 && (
        <>
          <Head title="What are you making?" text="The structure follows from this. Pick one to see it." />
          <div className={styles.two}>
            <div className={styles.kinds} role="radiogroup" aria-label="what you are making">
              {offer.kinds.map((k) => (
                <label key={k.id} className={styles.choice}>
                  <input type="radio" name="kind" checked={k.id === kind.id} onChange={() => setKindId(k.id)} />
                  <span>
                    <b>{k.title}</b>
                    <span>{k.hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <section className={styles.structure} aria-label="Structure">
              <h3>{kind.title}: its structure</h3>
              {kind.folders.length ? (
                <>
                  <dl>
                    {kind.folders.map(([folder, what]) => (
                      <div key={folder}>
                        <dt>{folder}</dt>
                        <dd>{what}</dd>
                      </div>
                    ))}
                  </dl>
                  <p>Written into AGENTS.md, which every agent is told to keep to.</p>
                </>
              ) : (
                <p>Nothing is set in advance. You describe the project, and the first job proposes the structure for you to review.</p>
              )}
            </section>
          </div>
          <div className={styles.actions}>
            <button className="btn" onClick={() => go(0)}>
              Back
            </button>
            <button className="btn btnPrimary" onClick={() => go(2)}>
              Next
            </button>
          </div>
        </>
      )}

      {step === 2 && (
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <Head title="A few details" text={kind.title} />
          <div className={styles.two}>
            <div className={styles.fields}>
              <label>
                <b>Name</b>
                <input className="input" aria-label="Name" value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                <b>What is it?</b>
                <textarea className="input" aria-label="What is it?" value={about} maxLength={2000} onChange={(e) => setAbout(e.target.value)} />
                <span>One or two sentences are enough.</span>
              </label>
              <label>
                <b>Folder</b>
                <input
                  className="input"
                  aria-label="Folder"
                  placeholder="~/Garry/…"
                  value={path}
                  spellCheck={false}
                  autoCapitalize="off"
                  onChange={(e) => setPath(e.target.value)}
                />
                <span>On this computer. Left empty, it is named after the project, in ~/Garry.</span>
              </label>
            </div>
            <div className={styles.fields}>
              {kind.stacks.length > 0 && (
                <fieldset className={styles.kinds}>
                  <legend>Built with</legend>
                  {kind.stacks.map((s) => (
                    <label key={s.id} className={styles.choice}>
                      <input type="radio" name="stack" checked={s.id === chosen.id} onChange={() => setStack(s.id)} />
                      <b>{s.title}</b>
                    </label>
                  ))}
                </fieldset>
              )}
              {needs.length > 0 && (
                <fieldset className={styles.kinds}>
                  <legend>It needs</legend>
                  {needs.map((x) => (
                    <label key={x.id} className={styles.choice}>
                      <input
                        type="checkbox"
                        checked={extras.includes(x.id)}
                        onChange={(e) => setExtras(e.target.checked ? [...extras, x.id] : extras.filter((y) => y !== x.id))}
                      />
                      <span>
                        <b>{x.title}</b>
                        <span>{x.hint}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
            </div>
          </div>
          <div className={styles.actions}>
            <button type="button" className="btn" onClick={() => go(1)}>
              Back
            </button>
            <button type="submit" className="btn btnPrimary" disabled={busy || !name.trim()}>
              {busy ? "Creating…" : "Create the project"}
            </button>
            {error && <Problem text={error} />}
          </div>
        </form>
      )}

      {step === 3 && made && (
        <>
          <Head title={`${made.name} is ready for its first job`} text={`It is in ${made.path}. Read the job and change what you like before it starts.`} />
          <div className={styles.fields}>
            <label>
              <b>First job</b>
              <textarea className={`input ${styles.job}`} aria-label="First job" value={job} onChange={(e) => setJob(e.target.value)} />
            </label>
          </div>
          <div className={styles.structure}>
            <h3>What happens next</h3>
            <ol>
              <li>
                The agent works on its own copy. You review it and <b>accept it into the project</b>.
              </li>
              <li>The next job builds on what you accepted.</li>
              <li>
                When a version is good enough, you <b>publish it to GitHub</b>: a repository Garry makes, or an empty one of yours.
              </li>
            </ol>
          </div>
          <div className={styles.actions}>
            <button className="btn btnPrimary" disabled={busy || !job.trim()} onClick={() => void start()}>
              {busy ? "Starting…" : "Start the job"}
            </button>
            <Link className="btn" href="/build">
              Not now
            </Link>
            {error && <Problem text={error} />}
          </div>
        </>
      )}
    </section>
  );
}

const Head = ({ title, text }: { title: string; text: string }) => (
  <div>
    <h2 className={styles.title}>{title}</h2>
    <p className={styles.sub}>{text}</p>
  </div>
);
const Problem = ({ text }: { text: string }) => (
  <span className={styles.problem} role="alert">
    {text}
  </span>
);
