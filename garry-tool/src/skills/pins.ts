import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Skills copied from another repository. The manifest pins each one: the
 * repository, the commit it was taken at, and the hash of the copy. A copy
 * edited in place, or updated without moving the pin, no longer matches.
 */
export interface Pin {
  repo: string;
  commit: string;
  /** the skill's folder in that repository */
  path: string;
  /** sha256 of the copy's SKILL.md */
  sha256: string;
}

export interface PinnedSkill {
  name: string;
  /** the copy's folder, relative to the skills root */
  path: string;
  pin: Pin;
}

export function pinnedSkills(skillsRoot: string): PinnedSkill[] {
  const raw = JSON.parse(readFileSync(join(skillsRoot, "manifest.json"), "utf8")) as { skills: { name: string; path: string; pin?: Pin }[] };
  return raw.skills.flatMap((s) => (s.pin ? [{ name: s.name, path: s.path, pin: s.pin }] : []));
}

export const hashOf = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** Every pinned skill whose copy is missing or is not the file that was pinned. */
export function checkPins(skillsRoot: string): { name: string; problem: string }[] {
  const out: { name: string; problem: string }[] = [];
  for (const s of pinnedSkills(skillsRoot)) {
    const file = join(skillsRoot, s.path, "SKILL.md");
    if (!existsSync(file)) out.push({ name: s.name, problem: `${s.path}/SKILL.md is missing` });
    else if (hashOf(file) !== s.pin.sha256)
      out.push({
        name: s.name,
        problem: `${s.path}/SKILL.md does not match the copy pinned from ${s.pin.repo}@${s.pin.commit.slice(0, 7)}: take it again from that repository and move the pin (commit and sha256) with it`,
      });
  }
  return out;
}
