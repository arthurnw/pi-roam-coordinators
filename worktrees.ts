// Git worktree creation helper for coordinator worker threads (`worktreePerThread`).

import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function slugify(title: string): string {
	const slug = title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 32);
	return slug || "thread";
}

function worktreeRoot(): string {
	const xdg = process.env.XDG_CONFIG_HOME?.trim();
	const base = xdg || path.join(os.homedir(), ".config");
	return path.join(base, "pi", "coordinators", "worktrees");
}

/**
 * If `baseFolder` is inside a git repository on this device, creates a fresh git worktree
 * on a new `arthur/coord-<slug>-<hex>` branch and returns its folder path.
 * Returns `null` when `baseFolder` is not a git repository or worktree creation fails.
 */
export async function maybeCreateWorktree(baseFolder: string, title: string): Promise<string | null> {
	try {
		const { stdout } = await execFileAsync("git", ["-C", baseFolder, "rev-parse", "--show-toplevel"], {
			timeout: 5_000,
		});
		const toplevel = stdout.trim();
		if (!toplevel) return null;

		const repoName = path.basename(toplevel).replace(/[^a-zA-Z0-9._-]+/g, "-") || "repo";
		const id = crypto.randomBytes(3).toString("hex");
		const slug = slugify(title);
		const branch = `arthur/coord-${slug}-${id}`;
		const targetDir = path.join(worktreeRoot(), repoName, `${slug}-${id}`);
		fs.mkdirSync(path.dirname(targetDir), { recursive: true });

		await execFileAsync("git", ["-C", toplevel, "worktree", "add", "-b", branch, targetDir], {
			timeout: 15_000,
		});
		return targetDir;
	} catch {
		return null;
	}
}
