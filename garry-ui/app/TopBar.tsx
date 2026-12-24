import Link, { usePathname } from "./lib/router";
import { refreshGarryStatus as refresh, useGarryStatus } from "./lib/status";
import { pageOf } from "./Nav";
import ProjectSwitcher from "./projects/ProjectSwitcher";
import { Icon } from "./icons";
import { client } from "./lib/client";
import { confirmAction } from "./lib/desktop";

/** Top bar for wide screens. Each agent count opens Live, where that work is. */
export default function TopBar() {
  const page = pageOf(usePathname());
  const status = useGarryStatus();
  const counts = status?.counts;
  const gauges = [
    { key: "needs-you", label: "need you", value: counts?.needsYou, icon: Icon.inbox, tone: "warn" },
    { key: "working", label: "working", value: counts?.working, icon: Icon.agent, tone: "run" },
    { key: "ready", label: "ready", value: counts?.done, icon: Icon.check, tone: "ok" },
  ];
  return (
    <header className="topbar">
      <div className="crumb">
        <ProjectSwitcher />
        <span className="crumbSep" aria-hidden="true">
          /
        </span>
        <span className="crumbPage">{page?.label ?? "Garry"}</span>
      </div>
      <nav className="gauges" aria-label="Garry at a glance">
        {status?.halted ? (
          <>
            <span className="badge danger">All agents stopped</span>
            <button className="btn btnGhost btnSm" onClick={() => void client.resumeAgents().then(refresh)}>
              Resume
            </button>
          </>
        ) : counts?.working ? (
          <button
            className="btn btnDanger btnSm"
            aria-label="stop all agents"
            onClick={() => void confirmAction("stop all agents").then((yes) => (yes ? client.stopAgents().then(refresh) : undefined))}
          >
            Stop all
          </button>
        ) : null}
        {gauges.map((g) => (
          <Link key={g.key} href="/live" className={`gauge ${g.tone}${g.value ? " lit" : ""}`} aria-label={`${g.value ?? 0} ${g.label}`}>
            {g.icon}
            <b>{g.value ?? 0}</b>
            <span>{g.label}</span>
          </Link>
        ))}
      </nav>
    </header>
  );
}
