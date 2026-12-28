/**
 * What a new project can be. The answer in the wizard decides its structure: the folders and the
 * stack written into its AGENTS.md, which every agent keeps to, and the first job proposed for it.
 */

export interface ProjectKind {
  id: string;
  title: string;
  hint: string;
  /** the first one is the default; empty when the person says it in words */
  stacks: { id: string; title: string }[];
  /** "path: what lives there", in the order shown */
  folders: [path: string, what: string][];
  extras: ExtraId[];
}

export const EXTRAS = {
  database: { title: "A database", hint: "Data that is kept", rule: "Data is kept in PostgreSQL. Schema changes are migrations, never edits by hand." },
  accounts: {
    title: "Accounts and sign-in",
    hint: "People have their own login",
    rule: "People sign in. Every route that reads or changes someone's data checks who asks.",
  },
  languages: {
    title: "More than one language",
    hint: "Texts in separate files",
    rule: "Texts people read live in translation files, one per language, never in the code.",
  },
} as const;
export type ExtraId = keyof typeof EXTRAS;

export const PROJECT_KINDS: ProjectKind[] = [
  {
    id: "website",
    title: "Website",
    hint: "Pages to read: a company page, a blog, a landing page",
    stacks: [
      { id: "astro", title: "Astro" },
      { id: "nextjs", title: "Next.js" },
      { id: "html", title: "Plain HTML and CSS" },
    ],
    folders: [
      ["src/pages", "one file per page"],
      ["src/components", "parts shared by pages"],
      ["src/styles", "design tokens and global styles"],
      ["public", "images, fonts and icons"],
      ["tests", "checks that pages load and links work"],
    ],
    extras: ["languages"],
  },
  {
    id: "web-app",
    title: "Web app",
    hint: "Runs in the browser, with no server of its own",
    stacks: [
      { id: "react-vite", title: "React with Vite" },
      { id: "vue-vite", title: "Vue with Vite" },
      { id: "svelte", title: "Svelte with Vite" },
    ],
    folders: [
      ["src/features", "one folder per feature: its screens, logic and tests"],
      ["src/components", "interface parts shared by features"],
      ["src/lib", "code with no interface"],
      ["public", "static files"],
      ["e2e", "tests in a real browser"],
    ],
    extras: ["languages"],
  },
  {
    id: "fullstack",
    title: "Web app with a backend",
    hint: "A browser app and the server behind it, in one repository",
    stacks: [
      { id: "react-fastify", title: "React and Fastify (Node.js)" },
      { id: "nextjs", title: "Next.js" },
      { id: "react-fastapi", title: "React and FastAPI (Python)" },
    ],
    folders: [
      ["apps/web", "what people see"],
      ["apps/api", "the server: routes, rules and data"],
      ["packages/shared", "types and contracts both sides use"],
      ["e2e", "tests of the whole app"],
    ],
    extras: ["database", "accounts", "languages"],
  },
  {
    id: "api",
    title: "API or backend",
    hint: "A server other programs talk to",
    stacks: [
      { id: "fastify", title: "Node.js with Fastify" },
      { id: "fastapi", title: "Python with FastAPI" },
      { id: "go", title: "Go" },
    ],
    folders: [
      ["src/routes", "one file per group of endpoints"],
      ["src/domain", "the rules, with no HTTP and no database in them"],
      ["src/data", "reading and writing data"],
      ["tests", "tests of the endpoints and the rules"],
    ],
    extras: ["database", "accounts"],
  },
  {
    id: "mobile",
    title: "Mobile app",
    hint: "For iPhone and Android",
    stacks: [
      { id: "expo", title: "React Native with Expo" },
      { id: "flutter", title: "Flutter" },
    ],
    folders: [
      ["app", "screens and the way between them"],
      ["components", "interface parts shared by screens"],
      ["lib", "code with no interface"],
      ["assets", "images, fonts and icons"],
      ["tests", "tests of the logic and the screens"],
    ],
    extras: ["accounts", "languages"],
  },
  {
    id: "microfrontends",
    title: "Microfrontends",
    hint: "One site made of parts that teams build and release on their own",
    stacks: [
      { id: "react-mf2", title: "React, Vite and Module Federation" },
      { id: "vue-mf2", title: "Vue, Vite and Module Federation" },
    ],
    folders: [
      ["apps/shell", "the host: navigation and what loads the parts"],
      ["apps/home", "the first part; each next one gets its own folder in apps"],
      ["packages/contracts", "what the parts expose to each other"],
      ["packages/ui", "design tokens and shared interface parts"],
      ["e2e", "tests of the parts together"],
    ],
    extras: ["accounts", "languages"],
  },
  {
    id: "tool",
    title: "Tool or library",
    hint: "A command for the terminal, or code others import",
    stacks: [
      { id: "typescript", title: "TypeScript" },
      { id: "python", title: "Python" },
      { id: "go", title: "Go" },
    ],
    folders: [
      ["src", "the code; what others use is exported from one place"],
      ["tests", "tests of everything that is exported"],
      ["examples", "short examples that run"],
    ],
    extras: [],
  },
  {
    id: "other",
    title: "Something else",
    hint: "Say it in your own words; the first job proposes the structure",
    stacks: [],
    folders: [],
    extras: [],
  },
];

export interface ProjectPlan {
  name: string;
  about: string;
  kind: ProjectKind;
  stack?: { id: string; title: string };
  extras: ExtraId[];
}

const rules = (p: ProjectPlan) => p.extras.map((e) => `- ${EXTRAS[e].rule}`);

/** What every agent reads first: what the project is, its stack and where things go. */
export function agentsMd(p: ProjectPlan): string {
  const out = [`# ${p.name}`, "", p.about || p.kind.title + ".", "", `- Kind: ${p.kind.title.toLowerCase()}`];
  if (p.stack) out.push(`- Stack: ${p.stack.title}. Ask before adding another framework or language.`);
  if (p.extras.length) out.push("", "## Rules", "", ...rules(p));
  out.push("", "## Structure", "");
  if (p.kind.folders.length) {
    out.push(...p.kind.folders.map(([path, what]) => `- \`${path}\`: ${what}`));
    out.push("", "Keep to this structure. A new top-level folder needs a line here, with the reason.");
  } else out.push("Not decided yet. The first job proposes it and writes it down here.");
  return out.join("\n") + "\n";
}

/** The job the wizard proposes to start with; the person reads and changes it before it runs. */
export function firstJob(p: ProjectPlan): string {
  const what = p.about || `a ${p.kind.title.toLowerCase()} called ${p.name}`;
  if (!p.kind.folders.length)
    return `Start this project from scratch: ${what}\n\nPropose the stack and the folder structure, write them into AGENTS.md, and build the smallest version that runs. Say in the README how to run and test it.`;
  return `Start this project from scratch: ${what}\n\nFollow the stack and the structure in AGENTS.md. Build the smallest version that runs from end to end, with one test for it, and say in the README how to run and test it.`;
}
