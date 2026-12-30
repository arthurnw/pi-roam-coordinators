// Read-only server-side spend aggregation for archived child threads of a coordinated workspace.
// Reads `server/store.sqlite` to find archived child sessions and each archived worker's `store.sqlite` (`pi.usage`)
// cached by `(mtimeMs, size)` on both the DB and WAL files so archived workers are never woken up.

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	type Admission,
	allow,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type SessionId,
	type Watchable,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import {
	type ArchivedSpendData,
	CoordinatorArchivedSpend,
	type LiveSessionSpend,
	type SpendCosts,
} from "./contract.ts";
import { messages } from "./messages.ts";

const SESSION_KIND = "pi.sessions.session";
const ZERO_COSTS: SpendCosts = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
const ALLOWED: Admission<Record<string, never>> = allow({});
const DENIED: Admission<never> = deny("coordinators: access denied", messages.message("guestNote"));

interface FileStamp {
	readonly dbMtimeMs: number;
	readonly dbSize: number;
	readonly walMtimeMs: number;
	readonly walSize: number;
}

interface CachedWorkerCosts {
	readonly stamp: FileStamp;
	readonly costs: SpendCosts;
}

function statFile(filePath: string): { mtimeMs: number; size: number } | null {
	try {
		const s = fs.statSync(filePath);
		return { mtimeMs: s.mtimeMs, size: s.size };
	} catch {
		return null;
	}
}

function readFileStamp(dbPath: string): FileStamp | null {
	const dbStat = statFile(dbPath);
	if (dbStat === null) return null;
	const walStat = statFile(`${dbPath}-wal`);
	return {
		dbMtimeMs: dbStat.mtimeMs,
		dbSize: dbStat.size,
		walMtimeMs: walStat?.mtimeMs ?? 0,
		walSize: walStat?.size ?? 0,
	};
}

function sameStamp(a: FileStamp, b: FileStamp): boolean {
	return (
		a.dbMtimeMs === b.dbMtimeMs && a.dbSize === b.dbSize && a.walMtimeMs === b.walMtimeMs && a.walSize === b.walSize
	);
}

function safeNumber(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Reads a single worker's `store.sqlite` (read-only) and sums the latest `pi.usage` document for each conversation
 * (main + subagents), matching `SessionSpend`'s ledger calculation without starting the worker.
 */
export function readWorkerUsageCosts(dbPath: string): SpendCosts {
	let input = 0;
	let output = 0;
	let cacheRead = 0;
	let cacheWrite = 0;
	let total = 0;

	let db: DatabaseSync | undefined;
	try {
		db = new DatabaseSync(dbPath, { readOnly: true });
		const rows = db
			.prepare(
				`SELECT r.content
				 FROM chord_documents d
				 JOIN chord_revisions r ON r.document_id = d.id
				 WHERE d.kind = 'pi.usage' AND r.kind = 'base'
				   AND r.seq = (
				     SELECT MAX(r2.seq)
				     FROM chord_revisions r2
				     WHERE r2.document_id = d.id AND r2.kind = 'base'
				   )`,
			)
			.all() as Array<{ content: string }>;

		for (const row of rows) {
			let parsed: {
				models?: Record<string, unknown>;
				tools?: Record<string, unknown>;
			};
			try {
				parsed = JSON.parse(row.content) as {
					models?: Record<string, unknown>;
					tools?: Record<string, unknown>;
				};
			} catch {
				continue;
			}

			for (const bucket of [parsed.models, parsed.tools]) {
				if (!bucket || typeof bucket !== "object") continue;
				for (const entry of Object.values(bucket)) {
					if (!entry || typeof entry !== "object") continue;
					const cost = (entry as { cost?: Record<string, unknown> }).cost;
					if (!cost || typeof cost !== "object") continue;
					input += safeNumber(cost.input);
					output += safeNumber(cost.output);
					cacheRead += safeNumber(cost.cacheRead);
					cacheWrite += safeNumber(cost.cacheWrite);
					total += safeNumber(cost.total);
				}
			}
		}
	} catch {
		return ZERO_COSTS;
	} finally {
		db?.close();
	}

	return { input, output, cacheRead, cacheWrite, total };
}

/**
 * Reads archived direct child session workspace IDs of `workspace` from `server/store.sqlite` (read-only).
 */
export function readArchivedChildSessions(serverDbPath: string, workspace: string): readonly string[] {
	let db: DatabaseSync | undefined;
	try {
		db = new DatabaseSync(serverDbPath, { readOnly: true });
		const rows = db
			.prepare(
				`SELECT workspace
				 FROM "pi.things.store:pi.things.workspaces"
				 WHERE parent = ? AND kind = ? AND archived != 0`,
			)
			.all(workspace, SESSION_KIND) as Array<{ workspace: string }>;
		return rows.map((row) => row.workspace);
	} catch {
		return [];
	} finally {
		db?.close();
	}
}

const DEFAULT_MAX_CACHE_ENTRIES = 2048;

/**
 * Stateful read-only reader for archived child-thread spend with bounded per-worker `(mtimeMs, size)` caching.
 */
export class ArchivedSpendReader {
	readonly #dataDir: string;
	readonly #maxCacheEntries: number;
	readonly #workerCache = new Map<string, CachedWorkerCosts>();

	constructor(dataDir: string, maxCacheEntries = DEFAULT_MAX_CACHE_ENTRIES) {
		this.#dataDir = dataDir;
		this.#maxCacheEntries = Math.max(1, maxCacheEntries);
	}

	forSession(sessionId: string): SpendCosts {
		const dbPath = path.join(this.#dataDir, "workers", sessionId, "store.sqlite");
		const stamp = readFileStamp(dbPath);
		if (stamp === null) {
			this.#workerCache.delete(sessionId);
			return ZERO_COSTS;
		}
		const cached = this.#workerCache.get(sessionId);
		if (cached !== undefined && sameStamp(cached.stamp, stamp)) {
			// Refresh insertion order for LRU eviction.
			this.#workerCache.delete(sessionId);
			this.#workerCache.set(sessionId, cached);
			return cached.costs;
		}
		const costs = readWorkerUsageCosts(dbPath);
		if (this.#workerCache.has(sessionId)) this.#workerCache.delete(sessionId);
		this.#workerCache.set(sessionId, { stamp, costs });
		while (this.#workerCache.size > this.#maxCacheEntries) {
			const oldest = this.#workerCache.keys().next().value;
			if (oldest === undefined) break;
			this.#workerCache.delete(oldest);
		}
		return costs;
	}

	forLiveSessions(sessionIds: readonly SessionId[]): LiveSessionSpend[] {
		return sessionIds.map((session) => ({ session, costs: this.forSession(session) }));
	}

	forWorkspace(workspace: string): ArchivedSpendData {
		const serverDbPath = path.join(this.#dataDir, "server", "store.sqlite");
		const archivedIds = readArchivedChildSessions(serverDbPath, workspace);
		if (archivedIds.length === 0) {
			return { count: 0, costs: ZERO_COSTS };
		}

		let input = 0;
		let output = 0;
		let cacheRead = 0;
		let cacheWrite = 0;
		let total = 0;

		for (const sessionId of archivedIds) {
			const costs = this.forSession(sessionId);
			input += costs.input;
			output += costs.output;
			cacheRead += costs.cacheRead;
			cacheWrite += costs.cacheWrite;
			total += costs.total;
		}

		return {
			count: archivedIds.length,
			costs: { input, output, cacheRead, cacheWrite, total },
		};
	}

	get cacheSize(): number {
		return this.#workerCache.size;
	}
}

/** Serves `CoordinatorArchivedSpend` on `host`, re-evaluating whenever a workspace's live children change. */
export function serveArchivedSpend(host: FacetHost<PiRoamPrincipal>): void {
	const readers = new Map<string, ArchivedSpendReader>();

	function getReader(dataDir: string): ArchivedSpendReader {
		let reader = readers.get(dataDir);
		if (reader === undefined) {
			reader = new ArchivedSpendReader(dataDir);
			readers.set(dataDir, reader);
		}
		return reader;
	}

	host.serve(
		CoordinatorArchivedSpend,
		({ workspace }, _principal, _admitted, objSelf) => {
			const runtime = objSelf.registry(ServerRuntime);
			const children = objSelf.get(Workspace, { workspace }).children;
			// Recompute archived spend only when the set of live child IDs changes (archive/restore/add/remove).
			const archivedKey = objSelf.derive([children], ([{ rows }]) =>
				rows
					.flatMap((row) => (row.presence.kind === "present" ? [row.workspace] : []))
					.sort()
					.join(" "),
			);
			// Recompute live per-session spend when any visible child session is added, removed, or has activity.
			// Cached by (mtimeMs, size) per worker DB/WAL so only changed sessions are re-read and no workers wake.
			const liveKey = objSelf.derive([children], ([{ rows }]) =>
				rows
					.flatMap((row) =>
						row.kind === SESSION_KIND && row.presence.kind === "present"
							? [`${row.workspace}\t${row.presence.touchedAt}\t${row.presence.attention}`]
							: [],
					)
					.sort()
					.join("\n"),
			);
			return {
				archived: objSelf.derive([archivedKey], () => getReader(runtime.value.dataDir).forWorkspace(workspace)),
				live: objSelf.derive([liveKey], ([key]) => {
					if (key === "") return [];
					const ids = key.split("\n").map((line) => line.split("\t")[0] as SessionId);
					return getReader(runtime.value.dataDir).forLiveSessions(ids);
				}),
			};
		},
		{
			admit: (_params, principal, admitSelf): Watchable<Admission<Record<string, never>>> =>
				admitSelf.derive([], () => (principal.kind === "person" ? ALLOWED : DENIED)),
		},
	);
}
