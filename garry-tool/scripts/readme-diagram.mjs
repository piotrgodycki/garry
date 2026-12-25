#!/usr/bin/env node
/**
 * The README's diagram of how a feature moves through Garry, by day and by night:
 *   node garry-tool/scripts/readme-diagram.mjs
 * The stages and who does them are the default routing (garry.routing.json).
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FONT = "'IBM Plex Sans', Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const THEMES = {
  light: {
    ink: "#17181b",
    muted: "#5f6570",
    line: "#d3d7dd",
    card: "#ffffff",
    panel: "#f4f5f7",
    clay: "#d9573a",
    blue: "#2563eb",
    green: "#15803d",
    amber: "#a16207",
  },
  dark: {
    ink: "#ecedef",
    muted: "#9aa0aa",
    line: "#34373e",
    card: "#1d1f23",
    panel: "#141517",
    clay: "#ee9b86",
    blue: "#6ea8ff",
    green: "#4ade80",
    amber: "#fbbf24",
  },
};
const STAGES = [
  ["Spec", "Garry", "Opus"],
  ["Plan", "Garry", "Opus"],
  ["Design", "Garry", "Opus"],
  ["Implement", "per repository", "Sonnet"],
  ["Review", "per repository", "Sonnet"],
  ["Test", "per repository", "Haiku"],
  ["Integrate", "Garry", "Sonnet"],
];

const diagram = (c) => {
  const text = (x, y, s, o = {}) =>
    `<text x="${x}" y="${y}" font-size="${o.size ?? 14}" font-weight="${o.weight ?? 400}" fill="${o.fill ?? c.ink}" text-anchor="${o.anchor ?? "middle"}">${s}</text>`;
  const card = (x, y, w, h, fill = c.card) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${fill}" stroke="${c.line}"/>`;
  const arrow = (x1, x2, y) =>
    `<path d="M${x1} ${y}H${x2 - 6}" stroke="${c.muted}" stroke-width="1.5"/><path d="M${x2 - 7} ${y - 4.5}L${x2} ${y}L${x2 - 7} ${y + 4.5}Z" fill="${c.muted}"/>`;
  const W = 112;
  const GAP = 8;
  const X0 = 222;
  const stages = STAGES.map(([name, who, model], i) => {
    const x = X0 + i * (W + GAP);
    const own = who === "Garry";
    return [
      card(x, 96, W, 104),
      `<circle cx="${x + 20}" cy="${118}" r="10" fill="${own ? c.clay : c.blue}" fill-opacity=".16"/>`,
      text(x + 20, 122.5, i + 1, { size: 12, weight: 600, fill: own ? c.clay : c.blue }),
      text(x + 36, 123, name, { anchor: "start", weight: 600, size: 13.5 }),
      text(x + 12, 156, who, { anchor: "start", size: 12.5, fill: c.muted }),
      text(x + 12, 180, model, { anchor: "start", size: 12.5, weight: 500, fill: own ? c.clay : c.blue }),
    ].join("");
  }).join("\n");
  const right = X0 + 7 * (W + GAP) - GAP;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="330" viewBox="0 0 1280 330" role="img" aria-label="How a feature moves through Garry: you describe it, Garry takes it through spec, plan, design, implement, review, test and integrate with an agent per repository, and you review and merge the draft pull requests" font-family="${FONT}">
${card(16, 96, 150, 104)}
${text(91, 128, "You", { weight: 600, size: 16 })}
${text(91, 154, "describe a feature,", { size: 12.5, fill: c.muted })}
${text(91, 172, "answer what is asked", { size: 12.5, fill: c.muted })}
${arrow(170, 198, 148)}
<rect x="202" y="24" width="${right - X0 + 40}" height="282" rx="16" fill="${c.panel}" stroke="${c.line}"/>
${text(222, 58, "Garry", { anchor: "start", weight: 600, size: 17 })}
${text(276, 58, "one supervisor, one conversation, an agent for every stage and repository", { anchor: "start", size: 13, fill: c.muted })}
${stages}
<rect x="${X0}" y="218" width="${right - X0}" height="32" rx="8" fill="${c.card}" stroke="${c.line}"/>
${text(X0 + 14, 239, "Contract Registry", { anchor: "start", weight: 600, size: 13 })}
${text(X0 + 138, 239, "the contract between services is updated and validated before any code is touched", { anchor: "start", size: 13, fill: c.muted })}
<circle cx="${X0 + 6}" cy="280" r="4" fill="${c.amber}"/>
${text(X0 + 18, 284.5, "Gates wait for you", { anchor: "start", size: 12.5, fill: c.muted })}
<circle cx="${X0 + 166}" cy="280" r="4" fill="${c.green}"/>
${text(X0 + 178, 284.5, "The project's checks run after every turn", { anchor: "start", size: 12.5, fill: c.muted })}
<circle cx="${X0 + 452}" cy="280" r="4" fill="${c.clay}"/>
${text(X0 + 464, 284.5, "Limits on time, cost and agents, and Stop all", { anchor: "start", size: 12.5, fill: c.muted })}
${arrow(right + 24, right + 52, 148)}
${card(right + 56, 96, 150, 104)}
${text(right + 131, 128, "Draft pull requests", { weight: 600, size: 14.5 })}
${text(right + 131, 154, "one per repository;", { size: 12.5, fill: c.muted })}
${text(right + 131, 172, "you review and merge", { size: 12.5, fill: c.muted })}
</svg>
`;
};

for (const [theme, colors] of Object.entries(THEMES)) {
  const path = `assets/how-it-works-${theme}.svg`;
  writeFileSync(join(root, path), diagram(colors));
  console.log(`wrote ${path}`);
}
