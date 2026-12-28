import type {
  AgentKeys,
  FileContent,
  FileEntry,
  GarryBundle,
  GarryStatus,
  GarryProject,
  GarryMessage,
  GarryQueue,
  LiveView,
  Pair,
  Chain,
  GarryProjects,
  GithubDeviceCode,
  GithubRepo,
  GithubStatus,
  Project,
  ProjectSettings,
  ReviewDue,
  Usage,
  PushPreview,
  GarryCommand,
  MemoryEntry,
  Thread,
  TerminalInfo,
  ThreadDiff,
  ThreadEvent,
} from "./types";
import type { NewProject, ProjectKinds, PublishPreview, PublishRequest } from "./local-types";
import { GarryError } from "./connect";
import { RegistryClient } from "./registry-client";
export class GarryClient extends RegistryClient {
  garryCommands = () => this.request<{ commands: GarryCommand[] }>("/api/garry/commands").then((r) => r.commands);
  /** open is a page to go to, when the command leads somewhere. */
  runGarryCommand = (text: string) => this.post<{ message: string; open?: string }>("/api/garry/commands", { text });
  /** Shared by Garry and every agent in the active project. */
  garryMemory = () => this.request<{ entries: MemoryEntry[] }>("/api/garry/memory").then((r) => r.entries);
  remember = (text: string) => this.post<MemoryEntry>("/api/garry/memory", { text });
  forget = (id: string) => this.request<MemoryEntry>(`/api/garry/memory/${encodeURIComponent(id)}`, { method: "DELETE" });
  projects = () => this.request<{ projects: Project[] }>("/api/projects").then((r) => r.projects);
  /** repo is owner/name; it is cloned on this computer. */
  /** Adds a folder on the computer running Garry; it must be a git repository. That computer only. */
  addProject = (path: string, name?: string) => this.post<Project>("/api/projects", { path, name });
  /** Takes a repository off Garry's list. Its folder is not touched. That computer only. */
  removeProject = (projectId: string) =>
    this.request<{ ok: true; name: string; path: string; jobs: number }>(`/api/projects/${projectId}`, { method: "DELETE" });
  importProject = (repo: string) => this.post<Project>("/api/projects/import", { repo });

  status = () => this.request<GarryStatus>("/api/status");
  /** Stops every agent and keeps any from starting until resumeAgents. */
  /** Whether a repository's full quality review is due. Asking starts nothing. */
  reviewDue = (projectId: string) => this.request<ReviewDue>(`/api/projects/${projectId}/review`);
  /** Starts the review as work of its own. */
  startReview = (projectId: string) => this.post<Thread>(`/api/projects/${projectId}/review`, {});
  /** What the agents used in the last days, for every repository or one. */
  usage = (days = 7, projectId?: string) => this.request<Usage>(`/api/usage?days=${days}${projectId ? `&project=${encodeURIComponent(projectId)}` : ""}`);
  stopAgents = () => this.post<{ stopped: number; halted: boolean }>("/api/agents/stop", {});
  resumeAgents = () => this.post<{ halted: boolean }>("/api/agents/resume", {});
  /** An Expo push token from a paired phone; null stops notifications. */
  setPushToken = (token: string | null) => this.post<{ ok: true; notifications: boolean; enabled: boolean }>("/api/push/token", { token });

  garryProjects = () => this.request<GarryProjects>("/api/garry-projects");
  createGarryProject = (name: string, description?: string) => this.post<GarryProject>("/api/garry-projects", { name, description });
  /** The registry and the repositories follow the active project. */
  useGarryProject = (id: string) => this.post<GarryProjects>("/api/garry-projects/active", { id });
  updateGarryProject = (id: string, patch: { name?: string; description?: string }) =>
    this.post<GarryProject>(`/api/garry-projects/${encodeURIComponent(id)}`, patch);
  removeGarryProject = (id: string) => this.request<GarryProjects>(`/api/garry-projects/${encodeURIComponent(id)}`, { method: "DELETE" });
  /** One .garry.json file: registry files and repositories as remotes, never tokens. */
  exportGarryProject = (id: string) => this.request<GarryBundle>(`/api/garry-projects/${encodeURIComponent(id)}/export`);
  importGarryProject = (bundle: unknown) => this.post<GarryProject>("/api/garry-projects/import", bundle);
  /** GitHub only. */
  clonePendingRepo = (id: string, remote: string) => this.post<Project>(`/api/garry-projects/${encodeURIComponent(id)}/repos/clone`, { remote });

  // GitHub calls work from this computer only.
  githubStatus = () => this.request<GithubStatus>("/api/github");
  /** The token is checked with GitHub before Garry keeps it. */
  connectGithubToken = (token: string) => this.post<{ login: string }>("/api/github/token", { token });
  /** Needs GARRY_GITHUB_CLIENT_ID. */
  startGithubDevice = () => this.post<GithubDeviceCode>("/api/github/device", {});
  pollGithubDevice = (deviceCode: string) =>
    this.post<{ status: "pending" | "slow_down" | "done" | "expired" | "denied"; login?: string }>("/api/github/device/poll", { deviceCode });
  disconnectGithub = () => this.request<{ ok: true }>("/api/github", { method: "DELETE" });
  githubRepos = (query = "") => this.request<{ repos: GithubRepo[] }>(`/api/github/repos?q=${encodeURIComponent(query)}`).then((r) => r.repos);
  /** Pairs are a writer and a reviewer; chains are steps in order. */
  teams = () => this.request<{ pairs: Pair[]; chains: Chain[] }>("/api/teams");
  /** A reviewer looks after each of the writer's turns, up to rounds times. */
  startPair = (task: string, projectId?: string, rounds?: number) => this.post<Pair>("/api/pairs", { task, projectId, rounds });
  /** Each step is its own agent in one working copy; after: begin once that work is done. */
  startChain = (steps: string[], opts: { name?: string; projectId?: string; after?: string } = {}) => this.post<Chain>("/api/chains", { steps, ...opts });
  addChainStep = (id: string, prompt: string) => this.post<Chain>(`/api/chains/${id}/steps`, { prompt });
  reorderChain = (id: string, order: string[]) => this.post<Chain>(`/api/chains/${id}/order`, { order });
  dropChainStep = (id: string, step: string) => this.request<Chain>(`/api/chains/${id}/steps/${step}`, { method: "DELETE" });
  stopChain = (id: string) => this.post<Chain>(`/api/chains/${id}/stop`, {});
  /** Messages run one at a time. */
  garryQueue = () => this.request<GarryQueue>("/api/garry/queue");
  tellGarry = (text: string, projectId?: string) => this.post<GarryMessage>("/api/garry/queue", { text, projectId });
  /** Only a message that has not started can be dropped. */
  dropMessage = (id: string) => this.request<{ cancelled: boolean }>(`/api/garry/queue/${id}`, { method: "DELETE" });
  /** Finished agents are included from the last `hours`. */
  live = (hours = 24) => this.request<LiveView>(`/api/live?hours=${hours}`);
  threads = (projectId?: string) =>
    this.request<{ threads: Thread[] }>(`/api/threads${projectId ? `?project=${encodeURIComponent(projectId)}` : ""}`).then((r) => r.threads);
  thread = (id: string) => this.request<{ thread: Thread; local?: boolean; events: ThreadEvent[] }>(`/api/threads/${id}`);
  /** Makes a new branch and worktree in the project, then starts the agent's first turn. */
  createThread = (projectId: string, prompt: string, title?: string) => this.post<Thread>("/api/threads", { projectId, prompt, title });
  sendMessage = (id: string, text: string) => this.post<{ ok: true }>(`/api/threads/${id}/messages`, { text });
  stopThread = (id: string) => this.post<{ stopped: boolean }>(`/api/threads/${id}/stop`, {});
  threadDiff = (id: string) => this.request<ThreadDiff>(`/api/threads/${id}/diff`);
  /** A yes or a no to the action an agent asked approval for; 409 when it asked for none. */
  decideApproval = (id: string, approve: boolean, note?: string) =>
    this.post<{ ok: boolean }>(`/api/threads/${id}/approval`, { approve, ...(note ? { note } : {}) });
  /** Red checks refuse the commit with 412; ignoreChecks makes it anyway, on a person's word. */
  commitThread = (id: string, message: string, ignoreChecks = false) =>
    this.post<Thread>(`/api/threads/${id}/commit`, { message, ...(ignoreChecks ? { ignoreChecks } : {}) });
  /** What a new project can be. */
  projectKinds = () => this.request<ProjectKinds>("/api/project-kinds");
  /** A folder with its own history, on the computer running Garry and nowhere else. job is what to give the first agent. */
  createProject = (project: NewProject) => this.post<{ project: Project; job: string }>("/api/projects/new", project);
  /** A local project: the work's commits go onto its own branch. 409 on a conflict, 412 over red checks. */
  acceptThread = (id: string, ignoreChecks = false) => this.post<Thread>(`/api/threads/${id}/accept`, ignoreChecks ? { ignoreChecks } : {});
  /** Leaves the conflict in the work's own copy and asks its agent to settle it. */
  resolveConflicts = (id: string) => this.post<Thread>(`/api/threads/${id}/resolve`, {});
  publishPreview = (projectId: string) => this.request<PublishPreview>(`/api/projects/${projectId}/publish`);
  /** Runs the project's checks on the version that would be published. This computer only, like publishing. */
  checkVersion = (projectId: string) => this.post<{ checking: true }>(`/api/projects/${projectId}/publish/check`, {});
  publishProject = (projectId: string, req: PublishRequest) =>
    this.post<{ url: string; repo: string; branch: string; sha: string }>(`/api/projects/${projectId}/publish`, req);
  /** create is what Garry would make when there is no remote yet. */
  githubRepo = (projectId: string) =>
    this.request<{ remote: string | null; local?: boolean; create: { owner: string; name: string } | null }>(`/api/projects/${projectId}/github-repo`);
  /** Adds it as origin and pushes the current branch. This computer only. */
  createGithubRepo = (projectId: string, opts: { owner?: string; name?: string; private?: boolean } = {}) =>
    this.post<{ owner: string; name: string; url: string; pushed: string | null }>(`/api/projects/${projectId}/github-repo`, opts);
  /**
   * When the project asks before pushing, confirmed must be true (show pushPreview first), else 428.
   * create is the GitHub repository to make first when the project has none.
   */
  openPullRequest = (id: string, title?: string, body?: string, confirmed = false, create?: { owner?: string; name?: string; private?: boolean }) =>
    this.post<Thread>(`/api/threads/${id}/pr`, { title, body, confirmed, create });
  pushPreview = (id: string) => this.request<PushPreview>(`/api/threads/${id}/push`);
  projectSettings = (projectId: string) => this.request<ProjectSettings>(`/api/projects/${projectId}/settings`);
  /** This computer only. */
  saveProjectSettings = (projectId: string, settings: Partial<ProjectSettings>) => this.post<ProjectSettings>(`/api/projects/${projectId}/settings`, settings);
  /** Which test keys a repository's agents and checks get, and what is wrong with them. */
  agentKeys = (projectId: string) => this.request<AgentKeys>(`/api/projects/${projectId}/agent-keys`);
  /** Makes .env.agents, its example and the .gitignore lines. This computer only. */
  setUpAgentKeys = (projectId: string) => this.post<AgentKeys>(`/api/projects/${projectId}/agent-keys`, {});
  /** root is /api/threads/:id, /api/projects/:id or /api/registry. This computer only. */
  listFiles = (root: string, path = "") =>
    this.request<{ path: string; entries: FileEntry[] }>(`${root}/files?path=${encodeURIComponent(path)}`).then((r) => r.entries);
  readFile = (root: string, path: string) => this.request<FileContent>(`${root}/file?path=${encodeURIComponent(path)}`);
  /** With sha, refused (409) when the file changed since it was read. */
  writeFile = (root: string, path: string, content: string, sha?: string) => this.post<FileContent>(`${root}/file`, { path, content, sha });
  threadFiles = (id: string, path = "") => this.listFiles(`/api/threads/${id}`, path);
  readThreadFile = (id: string, path: string) => this.readFile(`/api/threads/${id}`, path);
  writeThreadFile = (id: string, path: string, content: string, sha?: string) => this.writeFile(`/api/threads/${id}`, path, content, sha);

  /** Terminals work on the computer running Garry only; GARRY_TERMINAL=off disables them. */
  terminals = () => this.request<{ enabled: boolean; terminals: TerminalInfo[] }>("/api/terminals");
  /** root is "registry", "project:<id>" or "thread:<id>". */
  openTerminal = (root: string, cols?: number, rows?: number) => this.post<TerminalInfo>("/api/terminals", { root, cols, rows });
  terminalInput = (id: string, data: string) => this.post<{ ok: true }>(`/api/terminals/${id}/input`, { data });
  resizeTerminal = (id: string, cols: number, rows: number) => this.post<{ ok: true }>(`/api/terminals/${id}/resize`, { cols, rows });
  closeTerminal = (id: string) => this.request<{ ok: true }>(`/api/terminals/${id}`, { method: "DELETE" });

  /** Replays what the terminal printed so far, then streams until it exits (returns its code) or the signal aborts. */
  async followTerminal(id: string, onData: (data: string) => void, signal?: AbortSignal): Promise<{ code: number | null } | null> {
    const res = await this.f(`${this.base}/api/terminals/${id}/stream`, { headers: this.headers({ accept: "text/event-stream" }), signal });
    if (!res.ok || !res.body) throw new GarryError(`terminal: ${res.status}`, res.status);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return null;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const b of blocks) {
        const data = b
          .split("\n")
          .find((l) => l.startsWith("data:"))
          ?.slice(5)
          .trim();
        if (!data) continue;
        if (b.startsWith("event: exit")) return JSON.parse(data) as { code: number | null };
        onData(JSON.parse(data) as string);
      }
    }
  }

  /** Replays every event so far, then streams new ones until the signal aborts. */
  async threadEvents(id: string, onEvent: (e: ThreadEvent) => void, signal?: AbortSignal): Promise<void> {
    const res = await this.f(`${this.base}/api/threads/${id}/events`, { headers: this.headers({ accept: "text/event-stream" }), signal });
    if (!res.ok || !res.body) throw new GarryError(`thread events: ${res.status}`, res.status);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const b of blocks) {
        const data = b
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trim())
          .join("");
        if (data) onEvent(JSON.parse(data) as ThreadEvent);
      }
    }
  }
}
