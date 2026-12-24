import type { CrewState } from "../Crew";

/** How long ago, in a few characters. */
export const ago = (iso: string, now: number) => {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  return m < 1 ? "just now" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

export const face = (s: string): CrewState => (s === "work" || s === "wait" || s === "fail" || s === "done" ? s : "idle");
