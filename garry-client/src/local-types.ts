/** What a local project (made here, not on GitHub) would publish, and what stands in the way. */
export interface PublishPreview {
  branch: string;
  /** the version this is about; send it back when publishing */
  sha: string;
  total: number;
  commits: { sha: string; subject: string }[];
  /** the folder has edits that are not committed: they are not published */
  uncommitted: boolean;
  /** work that was not accepted, so not in this version */
  waiting: { id: string; title: string }[];
  gate: string;
  checking: boolean;
  /** the checks' result on this very version; null when they did not run on it */
  check: { ok: boolean; output: string; seconds: number } | null;
  connected: boolean;
  /** already set as origin, from an earlier try */
  remote: string | null;
  create: { owner: string; name: string } | null;
  refused: string | null;
}

export interface PublishRequest {
  confirmed: true;
  sha: string;
  ignoreChecks?: boolean;
  /** an empty repository of yours, owner/name */
  repo?: string;
  /** or one Garry makes */
  create?: { owner?: string; name?: string; private?: boolean };
}

/** What a new project can be; its kind decides the folders written into its AGENTS.md. */
export interface ProjectKind {
  id: string;
  title: string;
  hint: string;
  /** the first one is the default */
  stacks: { id: string; title: string }[];
  /** path and what lives there; empty when the first job proposes the structure */
  folders: [path: string, what: string][];
  extras: string[];
}

export interface ProjectKinds {
  kinds: ProjectKind[];
  extras: { id: string; title: string; hint: string }[];
}

export interface NewProject {
  name: string;
  kind: string;
  stack?: string;
  extras?: string[];
  about?: string;
  /** empty: a folder named after the project in ~/Garry */
  path?: string;
}
