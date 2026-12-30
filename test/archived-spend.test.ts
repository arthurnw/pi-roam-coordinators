// Unit tests for read-only archived child-thread spend aggregation and `(mtimeMs, size)` worker caching.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, it } from "node:test";
import { ArchivedSpendReader, readArchivedChildSessions, readWorkerUsageCosts } from "../archived-spend.ts";

const tempDirs: string[] = [];

function makeTempDataDir(): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "coordinators-archived-spend-"));
	tempDirs.push(dir);
	return dir;
}

function writeServerDb(
	dataDir: string,
	rows: readonly {
		readonly workspace: string;
		readonly kind: string;
		readonly parent: string;
		readonly archived: number;
	}[],
): string {
	const serverDir = path.join(dataDir, "server");
	fs.mkdirSync(serverDir, { recursive: true });
	const dbPath = path.join(serverDir, "store.sqlite");
	const db = new DatabaseSync(dbPath);
	try {
		db.exec(`
			CREATE TABLE IF NOT EXISTS "pi.things.store:pi.things.workspaces" (
				workspace TEXT PRIMARY KEY,
				kind TEXT NOT NULL,
				parent TEXT NOT NULL,
				archived INTEGER NOT NULL DEFAULT 0
			);
		`);
		const insert = db.prepare(
			`INSERT OR REPLACE INTO "pi.things.store:pi.things.workspaces" (workspace, kind, parent, archived) VALUES (?, ?, ?, ?)`,
		);
		for (const row of rows) {
			insert.run(row.workspace, row.kind, row.parent, row.archived);
		}
	} finally {
		db.close();
	}
	return dbPath;
}

function writeWorkerDb(
	dataDir: string,
	sessionId: string,
	docs: readonly {
		readonly id: number;
		readonly kind: string;
		readonly revisions: readonly { readonly seq: number; readonly kind: string; readonly content: string }[];
	}[],
): string {
	const workerDir = path.join(dataDir, "workers", sessionId);
	fs.mkdirSync(workerDir, { recursive: true });
	const dbPath = path.join(workerDir, "store.sqlite");
	const db = new DatabaseSync(dbPath);
	try {
		db.exec(`
			CREATE TABLE IF NOT EXISTS chord_documents (
				id INTEGER PRIMARY KEY,
				kind TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS chord_revisions (
				document_id INTEGER NOT NULL,
				seq INTEGER NOT NULL,
				kind TEXT NOT NULL,
				content TEXT NOT NULL
			);
		`);
		const insDoc = db.prepare(`INSERT OR REPLACE INTO chord_documents (id, kind) VALUES (?, ?)`);
		const insRev = db.prepare(`INSERT INTO chord_revisions (document_id, seq, kind, content) VALUES (?, ?, ?, ?)`);
		for (const doc of docs) {
			insDoc.run(doc.id, doc.kind);
			for (const rev of doc.revisions) {
				insRev.run(doc.id, rev.seq, rev.kind, rev.content);
			}
		}
	} finally {
		db.close();
	}
	return dbPath;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir !== undefined) fs.rmSync(dir, { recursive: true, force: true });
	}
});

describe("readWorkerUsageCosts", () => {
	it("sums the latest base pi.usage revision across main and subagent conversations and tools", () => {
		const dataDir = makeTempDataDir();
		const dbPath = writeWorkerDb(dataDir, "sess-1", [
			{
				id: 1,
				kind: "pi.usage",
				revisions: [
					{
						seq: 1,
						kind: "base",
						content: JSON.stringify({
							models: {
								"anthropic/claude-sonnet": {
									cost: { input: 99, output: 99, cacheRead: 99, cacheWrite: 99, total: 396 },
								},
							},
							tools: {},
						}),
					},
					{
						seq: 5,
						kind: "base",
						content: JSON.stringify({
							models: {
								"anthropic/claude-sonnet": {
									cost: { input: 0.4, output: 0.6, cacheRead: 0.1, cacheWrite: 0.05, total: 1.15 },
								},
							},
							tools: {
								"openai/gpt-image": {
									cost: { input: 0.02, output: 0.08, cacheRead: 0, cacheWrite: 0, total: 0.1 },
								},
							},
						}),
					},
				],
			},
			{
				id: 2,
				kind: "pi.usage",
				revisions: [
					{
						seq: 3,
						kind: "base",
						content: JSON.stringify({
							models: {
								"google/gemini-pro": {
									cost: { input: 0.1, output: 0.2, cacheRead: 0.03, cacheWrite: 0.01, total: 0.34 },
								},
							},
							tools: {},
						}),
					},
				],
			},
			{
				id: 3,
				kind: "pi.other",
				revisions: [{ seq: 1, kind: "base", content: JSON.stringify({ models: { x: { cost: { total: 500 } } } }) }],
			},
		]);

		const costs = readWorkerUsageCosts(dbPath);
		assert.ok(Math.abs(costs.input - 0.52) < 1e-9);
		assert.ok(Math.abs(costs.output - 0.88) < 1e-9);
		assert.ok(Math.abs(costs.cacheRead - 0.13) < 1e-9);
		assert.ok(Math.abs(costs.cacheWrite - 0.06) < 1e-9);
		assert.ok(Math.abs(costs.total - 1.59) < 1e-9);
	});

	it("returns zero costs when the worker database does not exist", () => {
		const costs = readWorkerUsageCosts(path.join(makeTempDataDir(), "missing.sqlite"));
		assert.deepEqual(costs, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 });
	});
});

describe("readArchivedChildSessions", () => {
	it("returns only archived direct child sessions of the given coordinator workspace", () => {
		const dataDir = makeTempDataDir();
		const serverDb = writeServerDb(dataDir, [
			{ workspace: "live-1", kind: "pi.sessions.session", parent: "coord-1", archived: 0 },
			{ workspace: "arch-1", kind: "pi.sessions.session", parent: "coord-1", archived: 1 },
			{ workspace: "arch-2", kind: "pi.sessions.session", parent: "coord-1", archived: 1 },
			{ workspace: "arch-sub", kind: "pi.coding.project", parent: "coord-1", archived: 1 },
			{ workspace: "other-arch", kind: "pi.sessions.session", parent: "coord-2", archived: 1 },
		]);

		const ids = readArchivedChildSessions(serverDb, "coord-1");
		assert.deepEqual([...ids].sort(), ["arch-1", "arch-2"]);
	});
});

describe("ArchivedSpendReader", () => {
	it("aggregates archived child sessions, caches per worker, and invalidates on file change", () => {
		const dataDir = makeTempDataDir();
		writeServerDb(dataDir, [
			{ workspace: "arch-1", kind: "pi.sessions.session", parent: "coord-1", archived: 1 },
			{ workspace: "arch-2", kind: "pi.sessions.session", parent: "coord-1", archived: 1 },
			{ workspace: "arch-no-db", kind: "pi.sessions.session", parent: "coord-1", archived: 1 },
			{ workspace: "live-1", kind: "pi.sessions.session", parent: "coord-1", archived: 0 },
		]);
		writeWorkerDb(dataDir, "arch-1", [
			{
				id: 1,
				kind: "pi.usage",
				revisions: [
					{
						seq: 1,
						kind: "base",
						content: JSON.stringify({
							models: {
								"anthropic/claude": {
									cost: { input: 1.0, output: 2.0, cacheRead: 0.5, cacheWrite: 0.1, total: 3.6 },
								},
							},
							tools: {},
						}),
					},
				],
			},
		]);
		const arch2Path = writeWorkerDb(dataDir, "arch-2", [
			{
				id: 1,
				kind: "pi.usage",
				revisions: [
					{
						seq: 1,
						kind: "base",
						content: JSON.stringify({
							models: {
								"google/gemini": {
									cost: { input: 0.2, output: 0.3, cacheRead: 0.1, cacheWrite: 0.0, total: 0.6 },
								},
							},
							tools: {},
						}),
					},
				],
			},
		]);

		const reader = new ArchivedSpendReader(dataDir);
		const first = reader.forWorkspace("coord-1");
		assert.equal(first.count, 3);
		assert.equal(reader.cacheSize, 2);
		assert.ok(Math.abs(first.costs.input - 1.2) < 1e-9);
		assert.ok(Math.abs(first.costs.output - 2.3) < 1e-9);
		assert.ok(Math.abs(first.costs.cacheRead - 0.6) < 1e-9);
		assert.ok(Math.abs(first.costs.cacheWrite - 0.1) < 1e-9);
		assert.ok(Math.abs(first.costs.total - 4.2) < 1e-9);

		// Second call hits cache with identical totals.
		const second = reader.forWorkspace("coord-1");
		assert.deepEqual(second, first);

		// Updating arch-2's DB changes its stamp and invalidates its cached entry.
		const db = new DatabaseSync(arch2Path);
		try {
			db.prepare(`INSERT INTO chord_revisions (document_id, seq, kind, content) VALUES (?, ?, ?, ?)`).run(
				1,
				2,
				"base",
				JSON.stringify({
					models: {
						"google/gemini": { cost: { input: 0.5, output: 0.7, cacheRead: 0.2, cacheWrite: 0.0, total: 1.4 } },
					},
					tools: {},
				}),
			);
		} finally {
			db.close();
		}
		// Ensure mtime advances even on fast filesystems.
		const future = new Date(Date.now() + 5_000);
		fs.utimesSync(arch2Path, future, future);

		const third = reader.forWorkspace("coord-1");
		assert.equal(third.count, 3);
		assert.ok(Math.abs(third.costs.total - 5.0) < 1e-9);

		// Workspace with no archived children returns zero.
		const empty = reader.forWorkspace("coord-empty");
		assert.deepEqual(empty, { count: 0, costs: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } });

		// Live session spend reads per-session costs without touching server/store.sqlite and reuses the worker cache.
		const live = reader.forLiveSessions(["arch-1", "arch-missing"] as never);
		assert.equal(live.length, 2);
		assert.equal(live[0]!.session, "arch-1");
		assert.ok(Math.abs(live[0]!.costs.total - 3.6) < 1e-9);
		assert.equal(live[1]!.session, "arch-missing");
		assert.deepEqual(live[1]!.costs, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 });
	});

	it("bounds the worker cache to maxCacheEntries", () => {
		const dataDir = makeTempDataDir();
		for (const id of ["s1", "s2", "s3"]) {
			writeWorkerDb(dataDir, id, [
				{
					id: 1,
					kind: "pi.usage",
					revisions: [
						{
							seq: 1,
							kind: "base",
							content: JSON.stringify({
								models: { m: { cost: { input: 0.1, output: 0.1, cacheRead: 0, cacheWrite: 0, total: 0.2 } } },
								tools: {},
							}),
						},
					],
				},
			]);
		}
		const reader = new ArchivedSpendReader(dataDir, 2);
		reader.forSession("s1");
		reader.forSession("s2");
		assert.equal(reader.cacheSize, 2);
		reader.forSession("s3");
		assert.equal(reader.cacheSize, 2);
	});
});
