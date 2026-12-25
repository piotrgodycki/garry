#!/usr/bin/env node
// A stand-in for the claude command, for the README's pictures only (readme-shots.ts): it prints the
// stream-json shapes Claude Code prints, for a small shop's worth of believable work, and writes the
// files it says it writes so the diff is real. What a task is about picks how its turn goes.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const args = process.argv.slice(2);
const prompt = args[args.indexOf("-p") + 1] ?? "";
const session = args.includes("--resume") ? args[args.indexOf("--resume") + 1] : `demo-${process.pid}`;
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const read = (file_path) => ({ name: "Read", input: { file_path } });
const edit = (file_path, body) => ({ name: "Edit", input: { file_path }, body });
const bash = (command) => ({ name: "Bash", input: { command } });

const NOTES = `# Spring sale

- 20% off running shoes, from Monday to Sunday
- A countdown on the home page and in the cart
- Free delivery over 60 euros during the sale

## Fixed

- The cart keeps its items after signing in
- Search shows the sale price, not the old one
`;
const BUTTON = `import { addToCart } from "../cart";

export function BuyButton({ sku }: { sku: string }) {
  return (
    <button className="buy" onClick={() => addToCart(sku, 1)}>
      Add to cart
    </button>
  );
}
`;
const CART = `export const CART_EVENT = "cart:item-added";

export function addToCart(sku: string, quantity: number) {
  window.dispatchEvent(new CustomEvent(CART_EVENT, { detail: { sku, quantity } }));
}
`;

/** how: done, ask (ends with a question), fail (the turn breaks), busy (still working when the picture is taken) */
const TURNS = [
  {
    when: /^\[review\]/,
    how: "done",
    steps: [read("src/cart/index.ts"), bash("git diff --stat")],
    says: "APPROVED\nThe cart has its own module, the event keeps its name and nothing else imports the old path.",
    cost: 0.09,
  },
  {
    when: /release notes/i,
    how: "done",
    steps: [read("CHANGELOG.md"), read("src/sale/banner.tsx"), edit("docs/release-notes.md", NOTES)],
    says: "The release notes for the spring sale are in docs/release-notes.md: what is on offer, and the two fixes that ship with it.\nGARRY: done",
    cost: 0.14,
  },
  {
    when: /buy button/i,
    how: "ask",
    steps: [read("src/product/ProductPage.tsx"), edit("src/product/BuyButton.tsx", BUTTON)],
    says: "The buy button is on the product page and adds one item to the cart.\nGARRY: ask Should it use the brand red, or the blue of the other buttons?",
    cost: 0.22,
  },
  {
    when: /summer sale/i,
    how: "ask",
    steps: [read("docs/release-notes.md"), read("src/sale/banner.tsx")],
    says: "Here is a plan for the sale: banners, a countdown and 20% off sandals.\nGARRY: ask Should the sale start on Monday?",
    cost: 0.12,
  },
  { when: /search prices/i, how: "fail", steps: [read("src/search/prices.ts"), bash("pnpm test search")], says: "", cost: 0.06 },
  {
    when: /cart to its own/i,
    how: "done",
    steps: [read("src/cart/QuickCart.tsx"), edit("src/cart/index.ts", CART), bash("git status --short")],
    says: "The cart now lives in its own module, with the cart:item-added event in one place.\nGARRY: done",
    cost: 0.31,
  },
  {
    when: /./,
    how: "busy",
    steps: [read("src/checkout/Checkout.tsx"), read("src/cart/index.ts"), edit("src/checkout/QuickCart.tsx", BUTTON)],
    says: "",
    cost: 0.2,
  },
];

const turn = TURNS.find((t) => t.when.test(prompt));
out({ type: "system", subtype: "init", session_id: session, apiKeySource: "none" });
for (const [i, step] of turn.steps.entries()) {
  const id = `t${i}`;
  out({ type: "assistant", message: { content: [{ type: "tool_use", id, name: step.name, input: step.input }] } });
  if (step.body) {
    mkdirSync(dirname(step.input.file_path), { recursive: true });
    writeFileSync(step.input.file_path, step.body);
  }
  out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });
}
if (turn.how === "busy") await wait(120_000);
if (turn.says) out({ type: "assistant", message: { content: [{ type: "text", text: turn.says }] } });
const failed = turn.how === "fail";
out({ type: "result", subtype: failed ? "error_during_execution" : "success", is_error: failed, total_cost_usd: turn.cost, session_id: session });
