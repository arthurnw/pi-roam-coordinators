import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { maybeCreateWorktree, resolveWorktreeRoot } from "../worktrees.ts";

describe("coordinator worktrees", () => {
	it("defaults worktree root to ~/worktrees", () => {
		assert.equal(resolveWorktreeRoot(), path.join(os.homedir(), "worktrees"));
		assert.equal(resolveWorktreeRoot("~/custom-wt"), path.join(os.homedir(), "custom-wt"));
	});

	it("supports off, detached (no branch), branch (no hardcoded user), and post-create hooks", async () => {
		const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "coord-wt-repo-"));
		const wtRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coord-wt-root-"));
		try {
			const repoDir = path.join(tmp, "demo");
			fs.mkdirSync(repoDir, { recursive: true });
			execFileSync("git", ["init", "-b", "main"], { cwd: repoDir });
			execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repoDir });
			execFileSync("git", ["config", "user.name", "Test User"], { cwd: repoDir });
			fs.writeFileSync(path.join(repoDir, "README.md"), "hi\n");
			execFileSync("git", ["add", "README.md"], { cwd: repoDir });
			execFileSync("git", ["commit", "-m", "init"], { cwd: repoDir });

			// off
			const none = await maybeCreateWorktree(repoDir, "Skip me", { mode: "off", root: wtRoot });
			assert.equal(none, null);

			// detached (default) + hook
			const detached = await maybeCreateWorktree(repoDir, "Fix bug", {
				mode: "detached",
				root: wtRoot,
				postCreateCommand: 'printf "%s|%s" "$REPO_NAME" "$BRANCH" > .hook-out',
			});
			assert.ok(detached);
			const headRef = execFileSync("git", ["-C", detached, "rev-parse", "--abbrev-ref", "HEAD"], {
				encoding: "utf8",
			}).trim();
			assert.equal(headRef, "HEAD");
			assert.equal(fs.readFileSync(path.join(detached, ".hook-out"), "utf8"), "demo|");

			// branch mode without prefix (no hardcoded username)
			const branched = await maybeCreateWorktree(repoDir, "Add feature", {
				mode: "branch",
				root: wtRoot,
			});
			assert.ok(branched);
			const branchName = execFileSync("git", ["-C", branched, "rev-parse", "--abbrev-ref", "HEAD"], {
				encoding: "utf8",
			}).trim();
			assert.match(branchName, /^coord-add-feature-[0-9a-f]{6}$/);

			// branch mode with custom prefix
			const prefixed = await maybeCreateWorktree(repoDir, "Refactor", {
				mode: "branch",
				root: wtRoot,
				branchPrefix: "team/",
			});
			assert.ok(prefixed);
			const prefixedBranch = execFileSync("git", ["-C", prefixed, "rev-parse", "--abbrev-ref", "HEAD"], {
				encoding: "utf8",
			}).trim();
			assert.match(prefixedBranch, /^team\/coord-refactor-[0-9a-f]{6}$/);
		} finally {
			fs.rmSync(tmp, { recursive: true, force: true });
			fs.rmSync(wtRoot, { recursive: true, force: true });
		}
	});
});
