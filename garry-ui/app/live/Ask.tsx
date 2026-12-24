import { useState, type FormEvent } from "react";
import type { LiveAsk } from "garry-client";
import Link from "../lib/router";
import { client } from "../lib/client";
import { confirmAction } from "../lib/desktop";
import styles from "./live.module.css";
import CrewFace from "../Crew";
import { ago, face } from "./util";

/** One thing that needs you: a question to answer, a step to approve or decline, or work that stopped. */
export default function Ask({ ask, now, onDone }: { ask: LiveAsk; now: number; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (message: string) => {
    if (!message.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await client.sendMessage(ask.threadId, message.trim());
      setText("");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(text);
  };
  const question = ask.kind === "question";
  const approval = ask.kind === "approval";
  const decide = async (approve: boolean) => {
    if (approve && !(await confirmAction(`approve: ${ask.text}`))) return;
    setBusy(true);
    setError(null);
    try {
      await client.decideApproval(ask.threadId, approve, text.trim() || undefined);
      setText("");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  if (approval)
    return (
      <article className={styles.ask} data-kind="approval" aria-label={`${ask.title}: wants your yes`}>
        <div className={styles.askTop}>
          <CrewFace role="dev" state={face("wait")} />
          <div className={styles.askWho}>
            <span>
              <b>{ask.title}</b> · {ask.project}
            </span>
            <strong>Wants your yes</strong>
          </div>
          <span className={styles.age}>{ago(ask.at, now)}</span>
        </div>
        <p className={styles.msg}>{ask.text}</p>
        <div className={styles.answer}>
          <input
            className="input"
            aria-label={`note for ${ask.title}`}
            placeholder="A note for the agent (optional)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={busy}
          />
          <button className="btn btnPrimary" type="button" disabled={busy} onClick={() => void decide(true)}>
            Approve
          </button>
          <button className="btn btnGhost" type="button" disabled={busy} onClick={() => void decide(false)}>
            Decline
          </button>
        </div>
        <Link className={styles.open} href={`/build/${ask.threadId}`}>
          Open the work
        </Link>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </article>
    );
  return (
    <article className={styles.ask} data-kind={ask.kind} aria-label={`${ask.title}: ${question ? "asks a question" : "stopped before finishing"}`}>
      <div className={styles.askTop}>
        <CrewFace role="dev" state={face(question ? "wait" : "fail")} />
        <div className={styles.askWho}>
          <span>
            <b>{ask.title}</b> · {ask.project}
          </span>
          <strong>{question ? "Asks a question" : "Stopped before finishing"}</strong>
        </div>
        <span className={styles.age}>{ago(ask.at, now)}</span>
      </div>
      {question || ask.text !== "Stopped before finishing" ? (
        <p className={question ? styles.msg : `${styles.msg} ${styles.mono}`}>{ask.text}</p>
      ) : (
        <p className={styles.msg}>It did not say why. Let it fix what went wrong, or open the work to look.</p>
      )}
      {question ? (
        <form className={styles.answer} onSubmit={submit}>
          <input
            className="input"
            aria-label={`answer ${ask.title}`}
            placeholder="Type your answer"
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={busy}
          />
          <button className="btn btnPrimary" type="submit" disabled={busy || !text.trim()}>
            Send
          </button>
        </form>
      ) : (
        <div className={styles.acts}>
          <button
            className="btn btnPrimary"
            type="button"
            disabled={busy}
            onClick={() => void send("That stopped before finishing. Look at what went wrong, fix it, and finish the task.")}
          >
            Let it fix
          </button>
        </div>
      )}
      <Link className={styles.open} href={`/build/${ask.threadId}`}>
        Open the work
      </Link>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </article>
  );
}
