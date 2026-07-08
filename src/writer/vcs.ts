import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { WORKSPACE_DIR } from "../config.js";

/**
 * Edit history: workspace/ is a git repo. The harness commits after every turn in
 * which the writer changed files, so `git log -p` replays the entire writing process.
 */

function git(args: string[]): { ok: boolean; out: string } {
  const r = spawnSync("git", args, { cwd: WORKSPACE_DIR, encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

let initialized = false;

export function ensureRepo(): void {
  if (initialized) return;
  fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
  if (!fs.existsSync(path.join(WORKSPACE_DIR, ".git"))) {
    git(["init"]);
    git(["config", "user.name", "writing-harness"]);
    git(["config", "user.email", "harness@local"]);
  }
  initialized = true;
}

export function commitWorkspace(message: string): void {
  try {
    ensureRepo();
    git(["add", "-A"]);
    const r = git(["commit", "-m", message]);
    // "nothing to commit" is fine — stay quiet
    if (!r.ok && !/nothing to commit|nothing added/.test(r.out)) {
      console.error(`[vcs] commit failed: ${r.out.slice(0, 200)}`);
    }
  } catch (err: any) {
    console.error(`[vcs] ${err.message}`);
  }
}
