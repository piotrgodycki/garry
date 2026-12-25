import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { tokenWithSource } from "./connect.js";

let loaded = false;

/** What came from Garry's own .env files and not from the shell: it is Garry's, so agents do not get it. */
export const fromEnvFiles = new Set<string>();

/**
 * Loads .env.local, then .env, once. Variables already in the environment win.
 * Values are never logged.
 */
export function loadEnv(root = "."): void {
  if (loaded) return;
  loaded = true;
  for (const name of [".env.local", ".env"]) {
    const file = resolve(root, name);
    if (!existsSync(file) || typeof process.loadEnvFile !== "function") continue;
    const before = new Set(Object.keys(process.env));
    try {
      process.loadEnvFile(file);
    } catch {
      // ignore a malformed file; its variables simply stay unset
    }
    for (const k of Object.keys(process.env)) if (!before.has(k)) fromEnvFiles.add(k);
  }
}

/**
 * GARRY_GITHUB_TOKEN, else the token saved when you connected in Garry, else the
 * GitHub CLI's sign in.
 */
export function githubToken(root = "."): string | undefined {
  loadEnv(root);
  return tokenWithSource()?.token;
}
