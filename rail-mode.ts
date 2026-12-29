// Shared state for the rail mode toggle ("coordinators" | "all") and the All tree's explicit fold state.
// Synced across the global mobile drawer and Coding's rail via localStorage + an in-tab subscriber set.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useCallback, useSyncExternalStore } from "react";

export type RailMode = "coordinators" | "all";

const MODE_KEY = "anw.coordinators:rail-mode";
const FOLDS_KEY = "anw.coordinators:rail-folds";

const modeListeners = new Set<() => void>();
const foldListeners = new Set<() => void>();

function readStoredMode(): RailMode | null {
	if (typeof localStorage === "undefined") return null;
	try {
		const raw = localStorage.getItem(MODE_KEY);
		return raw === "coordinators" || raw === "all" ? raw : null;
	} catch {
		return null;
	}
}

let cachedMode: RailMode | null | undefined;

function getModeSnapshot(): RailMode | null {
	if (cachedMode === undefined) cachedMode = readStoredMode();
	return cachedMode;
}

function subscribeMode(onChange: () => void): () => void {
	modeListeners.add(onChange);
	const onStorage = (event: StorageEvent) => {
		if (event.key !== MODE_KEY) return;
		cachedMode = readStoredMode();
		onChange();
	};
	if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
	return () => {
		modeListeners.delete(onChange);
		if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
	};
}

export function setRailMode(next: RailMode): void {
	cachedMode = next;
	try {
		localStorage.setItem(MODE_KEY, next);
	} catch {
		// Private browsing or quota errors: keep in-memory state.
	}
	for (const fn of modeListeners) fn();
}

/**
 * Current rail mode, falling back to `defaultMode` until the user explicitly picks one.
 * Once picked, the choice is shared between the global mobile drawer and Coding's rail.
 */
export function useRailMode(defaultMode: RailMode): readonly [RailMode, (next: RailMode) => void] {
	const stored = useSyncExternalStore(subscribeMode, getModeSnapshot, () => null);
	return [stored ?? defaultMode, setRailMode] as const;
}

export type WorkspaceFolds = Readonly<Record<string, boolean>>;

const EMPTY_FOLDS: WorkspaceFolds = {};

function readFolds(): WorkspaceFolds {
	if (typeof localStorage === "undefined") return EMPTY_FOLDS;
	try {
		const raw = localStorage.getItem(FOLDS_KEY);
		if (!raw) return EMPTY_FOLDS;
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return EMPTY_FOLDS;
		const next: Record<string, boolean> = {};
		for (const [key, value] of Object.entries(parsed)) {
			if (typeof value === "boolean") next[key] = value;
		}
		return next;
	} catch {
		return EMPTY_FOLDS;
	}
}

let cachedFolds: WorkspaceFolds | undefined;

function getFoldsSnapshot(): WorkspaceFolds {
	if (cachedFolds === undefined) cachedFolds = readFolds();
	return cachedFolds;
}

function writeFolds(next: WorkspaceFolds): void {
	cachedFolds = next;
	try {
		localStorage.setItem(FOLDS_KEY, JSON.stringify(next));
	} catch {
		// Ignore storage errors.
	}
	for (const fn of foldListeners) fn();
}

function subscribeFolds(onChange: () => void): () => void {
	foldListeners.add(onChange);
	const onStorage = (event: StorageEvent) => {
		if (event.key !== FOLDS_KEY) return;
		cachedFolds = readFolds();
		onChange();
	};
	if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
	return () => {
		foldListeners.delete(onChange);
		if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
	};
}

/**
 * Explicit user fold state for the global mobile drawer's All (Projects & Sessions) tree:
 * - `true`: explicitly expanded by the user
 * - `false`: explicitly collapsed by the user (never auto-expanded on navigation)
 * - `undefined`: untouched (falls back to default rule per workspace kind)
 */
export function useWorkspaceFolds() {
	const folds = useSyncExternalStore(subscribeFolds, getFoldsSnapshot, () => EMPTY_FOLDS);
	const setFold = useCallback((workspace: WorkspaceId, open: boolean) => {
		const current = getFoldsSnapshot();
		if (current[workspace] === open) return;
		writeFolds({ ...current, [workspace]: open });
	}, []);
	return { folds, setFold };
}
