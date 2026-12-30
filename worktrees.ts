// Git worktree creation helper for coordinator worker threads (`worktreeMode`).

import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { DEFAULT_WORKTREE_ROOT, type WorktreeMode } from "./contract.ts";

const execFileAsync = promisify(execFile);

export { DEFAULT_WORKTREE_ROOT };

/** Expands a leading `~` or `~/` to the user's home directory. */
export function expandHome(folder: string): string {
	if (folder === "~") return os.homedir();
	if (folder.startsWith("~/")) return path.join(os.homedir(), folder.slice(2));
	return folder;
}

function slugify(title: string): string {
	const slug = title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 32);
	return slug || "thread";
}

/** Resolves the base directory where coordinator worktrees live (default `~/worktrees`). */
export function resolveWorktreeRoot(configured?: string): string {
	const raw = configured?.trim() || DEFAULT_WORKTREE_ROOT;
	return expandHome(raw);
}

export type CreateThreadWorktreeOptions = {
	readonly mode?: WorktreeMode;
	readonly root?: string;
	readonly branchPrefix?: string;
	readonly postCreateCommand?: string;
};

/**
 * If `baseFolder` is inside a git repository on this device and `mode !== "off"`,
 * creates a fresh git worktree (either detached HEAD or on a new branch) and runs
 * the optional user-configured `postCreateCommand` shell hook inside it.
 * Returns `null` when `mode === "off"`, `baseFolder` is not a git repo, or creation fails.
 */
export async function maybeCreateWorktree(
	baseFolder: string,
	title: string,
	options: CreateThreadWorktreeOptions = {},
): Promise<string | null> {
	const mode: WorktreeMode = options.mode ?? "detached";
	if (mode === "off") return null;

	try {
		const { stdout } = await execFileAsync("git", ["-C", baseFolder, "rev-parse", "--show-toplevel"], {
			timeout: 5_000,
		});
		const toplevel = stdout.trim();
		if (!toplevel) return null;

		const repoName = path.basename(toplevel).replace(/[^a-zA-Z0-9._-]+/g, "-") || "repo";
		const id = crypto.randomBytes(3).toString("hex");
		const slug = slugify(title);
		const targetDir = path.join(resolveWorktreeRoot(options.root), repoName, `${slug}-${id}`);
		fs.mkdirSync(path.dirname(targetDir), { recursive: true });

		let branch = "";
		if (mode === "branch") {
			const prefix = options.branchPrefix?.trim() ?? "";
			branch = `${prefix}coord-${slug}-${id}`;
			await execFileAsync("git", ["-C", toplevel, "worktree", "add", "-b", branch, targetDir], {
				timeout: 15_000,
			});
		} else {
			await execFileAsync("git", ["-C", toplevel, "worktree", "add", "--detach", targetDir], {
				timeout: 15_000,
			});
		}

		const hook = options.postCreateCommand?.trim() ?? "";
		if (hook !== "") {
			try {
				await execFileAsync("/bin/sh", ["-c", hook], {
					cwd: targetDir,
					timeout: 60_000,
					env: {
						...process.env,
						WORKTREE_PATH: targetDir,
						REPO_ROOT: toplevel,
						REPO_NAME: repoName,
						BRANCH: branch,
					},
				});
			} catch {
				// Hook failure is non-fatal so the thread can still start in its worktree.
			}
		}

		return targetDir;
	} catch {
		return null;
	}
}
