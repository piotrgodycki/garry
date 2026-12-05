/**
 * The pre-installed skills of the stages that run on the supervisor before any code is
 * written (Spec and Plan) must be built, not planned: every manifest entry has a SKILL.md
 * that parses, matches the manifest, follows the shared layout and passes the audit.
 * Run with: pnpm -C garry-tool test:skills
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { SkillsManifestSchema } from "./schema.js";
import { validateSkills } from "./validate.js";
import { auditFiles, readSkillFolder } from "../audit.js";

const BUILT_STAGES = ["spec", "plan"] as const;
const SECTIONS = ["Purpose", "When to use", "Input", "Steps", "Output"];

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../skills");
const manifest = SkillsManifestSchema.parse(JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")));
const issues = validateSkills(root);

let failed = 0;
const expect = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  if (!ok) failed++;
};

const errors = issues.filter((i) => i.level === "error");
expect("check:skills reports no errors", errors.length === 0, errors.map((i) => `[${i.where}] ${i.message}`).join("; "));

const built = manifest.skills.filter((s) => (BUILT_STAGES as readonly string[]).includes(s.stage));
expect("the manifest lists Spec and Plan skills", built.length > 0);

for (const skill of built) {
  const dir = join(root, skill.path);
  const file = join(dir, "SKILL.md");
  if (!existsSync(file)) {
    expect(`${skill.name}: SKILL.md exists`, false, `missing at ${skill.path}/SKILL.md`);
    continue;
  }
  const src = readFileSync(file, "utf8");
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(src);
  const fm = (m ? parseYaml(m[1]) : {}) as { name?: unknown; description?: unknown; stage?: unknown };
  const body = m ? src.slice(m[0].length) : src;

  expect(`${skill.name}: frontmatter name matches the manifest`, fm.name === skill.name, `got ${String(fm.name)}`);
  expect(`${skill.name}: frontmatter stage matches the manifest`, fm.stage === skill.stage, `got ${String(fm.stage)}`);
  expect(`${skill.name}: description says when to use it`, typeof fm.description === "string" && /\buse it\b/i.test(fm.description));
  expect(`${skill.name}: title is the skill name`, new RegExp(`^# ${skill.name}\\s*$`, "m").test(body));
  const missing = SECTIONS.filter((s) => !new RegExp(`^## ${s}\\s*$`, "m").test(body));
  expect(`${skill.name}: has the shared sections`, missing.length === 0, `missing ${missing.join(", ")}`);
  const absent = [...skill.inputs, ...skill.outputs].filter((x) => !body.includes(x));
  expect(`${skill.name}: names its manifest inputs and outputs`, absent.length === 0, `not mentioned: ${absent.join(", ")}`);
  const nextSkills = manifest.skills.filter((s) => s.dependsOn.includes(skill.name)).map((s) => s.name);
  const unnamed = [...skill.dependsOn, ...nextSkills].filter((x) => !body.includes(`\`${x}\``));
  expect(`${skill.name}: names the skills before and after it`, unnamed.length === 0, `not mentioned: ${unnamed.join(", ")}`);
  const report = auditFiles(readSkillFolder(dir));
  expect(`${skill.name}: passes the security audit`, report.verdict === "pass", report.findings.map((f) => f.rule).join(", "));
}

console.log(`\n${failed === 0 ? "all" : `${failed} failing`} checks for the Spec and Plan skills`);
if (failed) process.exitCode = 1;
