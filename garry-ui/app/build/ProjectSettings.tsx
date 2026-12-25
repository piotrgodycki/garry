import { useEffect, useState } from "react";
import { GarryError, type ProjectSettings } from "garry-client";
import { client } from "../lib/client";
import styles from "./build.module.css";
import GithubHome from "./GithubHome";
import Usage from "./Usage";
import AgentKeysPanel from "./AgentKeys";
import Link from "../lib/router";

const MODES: { id: ProjectSettings["push"]; label: string; hint: string }[] = [
  { id: "ask", label: "Ask first", hint: "Garry shows the branch, the remote and the commits and waits for your yes." },
  { id: "allow", label: "Allow", hint: "Opening a pull request pushes straight away." },
  { id: "never", label: "Never", hint: "Nothing leaves this computer; push by hand." },
];

export default function ProjectSettingsPanel({ projectId }: { projectId: string }) {
  const [saved, setSaved] = useState<ProjectSettings | null>(null);
  const [draft, setDraft] = useState<ProjectSettings | null>(null);
  const [protectedText, setProtectedText] = useState("");
  const [readOnly, setReadOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setNote(null);
    client.projectSettings(projectId).then(
      (s) => {
        setSaved(s);
        setDraft(s);
        setProtectedText(s.protectedBranches.join(", "));
      },
      (e) => setNote({ ok: false, text: String((e as Error).message ?? e) }),
    );
  }, [projectId]);

  if (!draft || !saved) return note ? <span className="badge danger">{note.text}</span> : null;
  const set = (patch: Partial<ProjectSettings>) => setDraft({ ...draft, ...patch });
  const changed =
    JSON.stringify({ ...draft, protectedBranches: protectedText }) !== JSON.stringify({ ...saved, protectedBranches: saved.protectedBranches.join(", ") });

  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      const s = await client.saveProjectSettings(projectId, {
        ...draft,
        protectedBranches: protectedText
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      });
      setSaved(s);
      setDraft(s);
      setProtectedText(s.protectedBranches.join(", "));
      setNote({ ok: true, text: "Saved" });
    } catch (e) {
      if (e instanceof GarryError && e.status === 403) setReadOnly(true);
      setNote({ ok: false, text: String((e as Error).message ?? e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.settings}>
      <GithubHome projectId={projectId} />
      <fieldset className={styles.field} disabled={readOnly}>
        <legend className="fieldLabel">Pushing</legend>
        <div className={styles.segmented} role="radiogroup" aria-label="Pushing">
          {MODES.map((m) => (
            <button
              key={m.id}
              role="radio"
              aria-checked={draft.push === m.id}
              className={draft.push === m.id ? styles.segOn : ""}
              onClick={() => set({ push: m.id })}
            >
              {m.label}
            </button>
          ))}
        </div>
        <span className={styles.meta}>{MODES.find((m) => m.id === draft.push)?.hint}</span>
      </fieldset>
      <label className={styles.field}>
        <span className="fieldLabel">Pull requests into</span>
        <input
          className="input"
          disabled={readOnly}
          placeholder="Empty: the repository's default branch"
          value={draft.baseBranch}
          onChange={(e) => set({ baseBranch: e.target.value })}
        />
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">Branch prefix</span>
        <input className="input" disabled={readOnly} value={draft.branchPrefix} onChange={(e) => set({ branchPrefix: e.target.value })} />
        <span className={styles.meta}>New work: {draft.branchPrefix}add-dark-mode-x1y2</span>
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">Protected branches</span>
        <input className="input" disabled={readOnly} value={protectedText} onChange={(e) => setProtectedText(e.target.value)} />
        <span className={styles.meta}>Never pushed to, even with a yes. Comma separated, * matches anything.</span>
      </label>
      <label className={styles.check}>
        <input type="checkbox" disabled={readOnly} checked={draft.draftPr} onChange={(e) => set({ draftPr: e.target.checked })} />
        Open pull requests as drafts
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">Largest file an agent may commit</span>
        <input
          className="input"
          type="number"
          min={0}
          step={500}
          disabled={readOnly}
          aria-label="largest file in tokens"
          value={draft.maxFileTokens ?? 5000}
          onChange={(e) => set({ maxFileTokens: Number(e.target.value) })}
        />
        <span className={styles.meta}>
          In tokens (bytes / 4). A commit with a bigger file is refused with how to split it, so agents can read every file whole. 0 turns it off.
        </span>
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">Checks after every turn</span>
        <input
          className="input"
          disabled={readOnly}
          spellCheck={false}
          placeholder="Empty: none. For example: pnpm typecheck && pnpm lint && pnpm test"
          aria-label="checks command"
          value={draft.gate ?? ""}
          onChange={(e) => set({ gate: e.target.value })}
        />
        <span className={styles.meta}>
          One command Garry runs in the work's folder when an agent finishes a turn. Red results go back to the agent; green work is ready for your review.
        </span>
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">Times red checks go back to the agent</span>
        <input
          className="input"
          type="number"
          min={0}
          max={5}
          disabled={readOnly}
          aria-label="times red checks go back to the agent"
          value={draft.gateRetries ?? 2}
          onChange={(e) => set({ gateRetries: Number(e.target.value) })}
        />
        <span className={styles.meta}>After that the work waits for you, with what the checks printed. 0 asks you at once.</span>
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">What the checks are kept from</span>
        <select
          className="input"
          disabled={readOnly}
          aria-label="what the checks are kept from"
          value={draft.gateSandbox ?? "off"}
          onChange={(e) => set({ gateSandbox: e.target.value as ProjectSettings["gateSandbox"] })}
        >
          <option value="off">Garry's and GitHub's tokens only</option>
          <option value="secrets">Every secret in the environment</option>
          <option value="network">Secrets and the network</option>
        </select>
        <span className={styles.meta}>The checks run code an agent has just changed. Without the network they must not need to download anything.</span>
      </label>
      <AgentKeysPanel projectId={projectId} />
      <label className={styles.field}>
        <span className="fieldLabel">Longest turn, in minutes</span>
        <input
          className="input"
          type="number"
          min={0}
          max={240}
          disabled={readOnly}
          aria-label="longest turn in minutes"
          value={draft.turnMinutes ?? 20}
          onChange={(e) => set({ turnMinutes: Number(e.target.value) })}
        />
        <span className={styles.meta}>A turn that takes longer is stopped and waits for you. 0 is no limit.</span>
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">Agents at work at once</span>
        <input
          className="input"
          type="number"
          min={0}
          max={20}
          disabled={readOnly}
          aria-label="agents at work at once"
          value={draft.maxAgents ?? 2}
          onChange={(e) => set({ maxAgents: Number(e.target.value) })}
        />
        <span className={styles.meta}>In this repository. More work waits for a free agent. 0 is no limit.</span>
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">Budget for a day, in dollars</span>
        <input
          className="input"
          type="number"
          min={0}
          step={1}
          disabled={readOnly}
          aria-label="budget for a day in dollars"
          value={draft.dailyBudgetUsd ?? 15}
          onChange={(e) => set({ dailyBudgetUsd: Number(e.target.value) })}
        />
        <span className={styles.meta}>
          Counted from what Claude Code reports for each turn (on a Claude plan that is an estimate, not a bill). Once spent, no new turn starts today. 0 is no
          budget.
        </span>
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">Who pays for the agents</span>
        <select
          className="input"
          disabled={readOnly}
          aria-label="who pays for the agents"
          value={draft.billing ?? "plan"}
          onChange={(e) => set({ billing: e.target.value as ProjectSettings["billing"] })}
        >
          <option value="plan">The Claude plan only</option>
          <option value="any">The API, when a key is set</option>
        </select>
        <span className={styles.meta}>
          Plan only keeps API keys away from the agents. With the API, Claude Code uses a key from the environment before the plan and bills the API for every
          turn: the limits here are then what you pay. Which model does which stage is set in <Link href="/routing">Routing</Link>.
        </span>
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">Most a turn may cost, in dollars</span>
        <input
          className="input"
          type="number"
          min={0}
          step={0.5}
          disabled={readOnly}
          aria-label="most a turn may cost in dollars"
          value={draft.turnBudgetUsd ?? 2}
          onChange={(e) => set({ turnBudgetUsd: Number(e.target.value) })}
        />
        <span className={styles.meta}>Claude Code stops a turn that goes over, by its own estimate. 0 is no stop.</span>
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">How hard the model thinks</span>
        <select
          className="input"
          disabled={readOnly}
          aria-label="how hard the model thinks"
          value={draft.effort ?? ""}
          onChange={(e) => set({ effort: e.target.value as ProjectSettings["effort"] })}
        >
          <option value="">Left to the model</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
        <span className={styles.meta}>Less effort uses less of the plan's limit on every turn.</span>
      </label>
      <label className={styles.field}>
        <span className="fieldLabel">Remind about a quality review every, in days</span>
        <input
          className="input"
          type="number"
          min={0}
          max={365}
          disabled={readOnly}
          aria-label="remind about a quality review every this many days"
          value={draft.reviewEveryDays ?? 7}
          onChange={(e) => set({ reviewEveryDays: Number(e.target.value) })}
        />
        <span className={styles.meta}>Only a reminder on Build with a button. Garry never starts the review by itself. 0 is no reminder.</span>
      </label>
      <Usage projectId={projectId} />
      <label className={styles.field}>
        <span>What Garry does by itself</span>
        <select
          className="input"
          disabled={readOnly}
          aria-label="what Garry does by itself"
          value={draft.autonomy ?? 1}
          onChange={(e) => set({ autonomy: Number(e.target.value) as 1 | 2 | 3 })}
        >
          <option value={1}>Nothing: you commit and open pull requests</option>
          <option value={2}>Commits work that is green and approved</option>
          <option value={3}>Commits it and opens a draft pull request</option>
        </select>
        <span className={styles.meta}>
          Only for a pair, once the checks are green and the reviewer approved, and each step is written in the work's log with the reason. A draft pull request
          needs pushes set to allow. Garry never merges.
        </span>
      </label>
      <div className={styles.row}>
        {!readOnly && (
          <button className="btn btnPrimary" disabled={!changed || busy} onClick={() => void save()}>
            {busy ? "Saving…" : "Save"}
          </button>
        )}
        {readOnly && <span className={styles.meta}>Settings are changed on the computer running Garry.</span>}
        {note && <span className={`badge ${note.ok ? "ok" : "danger"}`}>{note.text}</span>}
      </div>
    </div>
  );
}
