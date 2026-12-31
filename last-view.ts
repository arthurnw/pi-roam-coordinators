// Lightweight, zero-overhead last-open-view memory per coordinated workspace: a bounded LRU map in `localStorage`
// recording which tab or child thread was last open, plus pure arrival/restore logic so navigating away and back
// restores that view with `replace` while explicit switches back to Chat or Threads stay put.

import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { AppRoute, Shown } from "./route.ts";

/** A rememberable view inside a coordinated workspace. */
export type SavedView =
	| { readonly kind: "chat" }
	| { readonly kind: "threads" }
	| { readonly kind: "context" }
	| { readonly kind: "scratchpad" }
	| { readonly kind: "files" }
	| { readonly kind: "thread"; readonly session: SessionId };

/** Minimal storage surface needed by the LRU store (compatible with `localStorage`). */
export type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** Versioned `localStorage` key for the workspace -> last-view LRU map. */
export const LAST_VIEW_STORAGE_KEY = "anw.coordinators.last-view.v1";

/** Maximum number of workspaces retained in the LRU map. */
export const DEFAULT_MAX_ENTRIES = 64;

/** Bounded LRU store mapping coordinated workspace ids to their last open view. */
export type LastViewStore = {
	readonly get: (workspace: WorkspaceId) => SavedView | undefined;
	readonly set: (workspace: WorkspaceId, view: SavedView) => void;
	readonly delete: (workspace: WorkspaceId) => void;
	readonly size: () => number;
};

/** Whether a saved tab or child thread can be restored right now. */
export type RestoreAvailability = {
	/** Whether `SessionParts` has loaded (distinguishes loading from plugin disabled). */
	readonly partsReady: boolean;
	readonly hasScratchpad: boolean;
	readonly hasFiles: boolean;
	/** Whether workspace child threads have settled (`threads.kind !== "loading"`). */
	readonly threadsReady: boolean;
	/** Returns true when `session` is still an active, non-archived child thread of the workspace. */
	readonly hasThread: (session: SessionId) => boolean;
};

/** What to do on initial arrival at a coordinated workspace's bare default URL. */
export type RestoreDecision =
	| { readonly kind: "wait" }
	| { readonly kind: "none" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "tab"; readonly route: AppRoute }
	| { readonly kind: "thread"; readonly session: SessionId };

/** Arrival lifecycle for one mounted `WorkspaceScreen` instance. */
export type ArrivalStatus = "pending" | "redirecting" | "settled";

/** Extracts a rememberable view from `shown`, or `null` for transient views (`new`, hosted `target`). */
export function savedViewOf(shown: Shown): SavedView | null {
	switch (shown.kind) {
		case "chat":
		case "threads":
		case "context":
		case "scratchpad":
		case "files":
			return { kind: shown.kind };
		case "thread":
			return { kind: "thread", session: shown.session };
		case "new":
		case "target":
			return null;
	}
}

/** Decides whether and how to restore `saved` upon arriving at the bare default URL. */
export function resolveRestoredView(saved: SavedView | undefined, availability: RestoreAvailability): RestoreDecision {
	if (saved === undefined || saved.kind === "chat") return { kind: "none" };
	switch (saved.kind) {
		case "threads":
		case "context":
			return { kind: "tab", route: { kind: saved.kind } };
		case "scratchpad":
			if (!availability.partsReady) return { kind: "wait" };
			return availability.hasScratchpad ? { kind: "tab", route: { kind: "scratchpad" } } : { kind: "unavailable" };
		case "files":
			if (!availability.partsReady) return { kind: "wait" };
			return availability.hasFiles ? { kind: "tab", route: { kind: "files" } } : { kind: "unavailable" };
		case "thread":
			if (!availability.threadsReady) return { kind: "wait" };
			return availability.hasThread(saved.session)
				? { kind: "thread", session: saved.session }
				: { kind: "unavailable" };
	}
}

/**
 * Pure step for arrival restoration and in-workspace view recording.
 *
 * - While `"pending"` at the bare default URL: resolves any saved view (waiting for availability if needed, clearing
 *   stale entries if unavailable, or transitioning to `"redirecting"` when replacing the route).
 * - While `"redirecting"` at the bare default URL: waits for the `replace` navigation to commit without overwriting
 *   the saved view with `"chat"` (also guards against React StrictMode double-effect runs).
 * - Once `"settled"` (or arriving directly at a non-bare URL): records every saveable `shown` view.
 */
export function stepLastView(input: {
	readonly status: ArrivalStatus;
	readonly workspace: WorkspaceId;
	readonly isBareDefault: boolean;
	readonly shown: Shown;
	readonly availability: RestoreAvailability;
	readonly store: LastViewStore;
}): {
	readonly nextStatus: ArrivalStatus;
	readonly navigate?:
		| { readonly kind: "tab"; readonly route: AppRoute }
		| { readonly kind: "thread"; readonly session: SessionId };
} {
	const { status, workspace, isBareDefault, shown, availability, store } = input;
	if (status === "pending") {
		if (!isBareDefault) {
			const view = savedViewOf(shown);
			if (view !== null) store.set(workspace, view);
			return { nextStatus: "settled" };
		}
		const decision = resolveRestoredView(store.get(workspace), availability);
		switch (decision.kind) {
			case "wait":
				return { nextStatus: "pending" };
			case "none":
				return { nextStatus: "settled" };
			case "unavailable":
				store.delete(workspace);
				return { nextStatus: "settled" };
			case "tab":
			case "thread":
				return { nextStatus: "redirecting", navigate: decision };
		}
	}
	if (status === "redirecting" && isBareDefault) {
		return { nextStatus: "redirecting" };
	}
	const view = savedViewOf(shown);
	if (view !== null) store.set(workspace, view);
	return { nextStatus: "settled" };
}

/** Creates a bounded LRU last-view store backed by `storage` (falls back to in-memory only when `storage` is null). */
export function createLastViewStore(
	storage: StorageLike | null = defaultStorage(),
	maxEntries: number = DEFAULT_MAX_ENTRIES,
): LastViewStore {
	const limit = Math.max(1, Math.floor(maxEntries));
	let entries: Map<WorkspaceId, SavedView> | null = null;
	let lastKey: WorkspaceId | undefined;

	const ensureLoaded = (): Map<WorkspaceId, SavedView> => {
		if (entries !== null) return entries;
		entries = readEntries(storage, limit);
		lastKey = undefined;
		for (const key of entries.keys()) lastKey = key;
		return entries;
	};

	const persist = (map: Map<WorkspaceId, SavedView>) => {
		if (storage === null) return;
		try {
			storage.setItem(LAST_VIEW_STORAGE_KEY, JSON.stringify([...map]));
		} catch {
			// Quota exceeded or restricted storage: keep in-memory state working silently.
		}
	};

	return {
		get(workspace) {
			return ensureLoaded().get(workspace);
		},
		set(workspace, view) {
			const map = ensureLoaded();
			const existing = map.get(workspace);
			if (existing !== undefined && lastKey === workspace && sameSavedView(existing, view)) return;
			if (existing !== undefined) map.delete(workspace);
			map.set(workspace, view);
			lastKey = workspace;
			while (map.size > limit) {
				const oldest = map.keys().next().value;
				if (oldest === undefined) break;
				map.delete(oldest);
			}
			persist(map);
		},
		delete(workspace) {
			const map = ensureLoaded();
			if (!map.delete(workspace)) return;
			if (lastKey === workspace) {
				lastKey = undefined;
				for (const key of map.keys()) lastKey = key;
			}
			persist(map);
		},
		size() {
			return ensureLoaded().size;
		},
	};
}

/** Shared browser-backed last-view store used by `WorkspaceScreen` and `PanelTabs`. */
export const lastViewStore: LastViewStore = createLastViewStore();

function defaultStorage(): StorageLike | null {
	try {
		return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
	} catch {
		return null;
	}
}

function sameSavedView(a: SavedView, b: SavedView): boolean {
	if (a.kind !== b.kind) return false;
	return a.kind === "thread" && b.kind === "thread" ? a.session === b.session : true;
}

function parseSavedView(raw: unknown): SavedView | null {
	if (typeof raw !== "object" || raw === null || !("kind" in raw)) return null;
	const kind = (raw as { readonly kind: unknown }).kind;
	switch (kind) {
		case "chat":
		case "threads":
		case "context":
		case "scratchpad":
		case "files":
			return { kind };
		case "thread": {
			const session = (raw as { readonly session?: unknown }).session;
			return typeof session === "string" && session.length > 0
				? { kind: "thread", session: session as SessionId }
				: null;
		}
		default:
			return null;
	}
}

function readEntries(storage: StorageLike | null, limit: number): Map<WorkspaceId, SavedView> {
	const map = new Map<WorkspaceId, SavedView>();
	if (storage === null) return map;
	let raw: string | null = null;
	try {
		raw = storage.getItem(LAST_VIEW_STORAGE_KEY);
	} catch {
		return map;
	}
	if (raw === null) return map;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return map;
	}
	if (!Array.isArray(parsed)) return map;
	for (const item of parsed) {
		if (!Array.isArray(item) || item.length !== 2) continue;
		const [workspace, value] = item;
		if (typeof workspace !== "string" || workspace.length === 0) continue;
		const view = parseSavedView(value);
		if (view === null) continue;
		map.delete(workspace as WorkspaceId);
		map.set(workspace as WorkspaceId, view);
	}
	while (map.size > limit) {
		const oldest = map.keys().next().value;
		if (oldest === undefined) break;
		map.delete(oldest);
	}
	return map;
}
