// Shared state for the rail mode toggle ("coordinators" | "all") and the All tree's expanded places.
// Synced across the global mobile drawer and Coding's rail via localStorage + an in-tab subscriber set.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useCallback, useSyncExternalStore } from "react";

export type RailMode = "coordinators" | "all";

const MODE_KEY = "anw.coordinators:rail-mode";
const EXPANDED_KEY = "anw.coordinators:rail-expanded";

const modeListeners = new Set<() => void>();
const expandedListeners = new Set<() => void>();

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

function readExpanded(): ReadonlySet<string> {
	if (typeof localStorage === "undefined") return new Set();
	try {
		const raw = localStorage.getItem(EXPANDED_KEY);
		if (!raw) return new Set();
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return new Set();
		return new Set(parsed.filter((item): item is string => typeof item === "string"));
	} catch {
		return new Set();
	}
}

let cachedExpanded: ReadonlySet<string> | undefined;

function getExpandedSnapshot(): ReadonlySet<string> {
	if (cachedExpanded === undefined) cachedExpanded = readExpanded();
	return cachedExpanded;
}

function writeExpanded(next: ReadonlySet<string>): void {
	cachedExpanded = next;
	try {
		localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next]));
	} catch {
		// Ignore storage errors.
	}
	for (const fn of expandedListeners) fn();
}

function subscribeExpanded(onChange: () => void): () => void {
	expandedListeners.add(onChange);
	return () => {
		expandedListeners.delete(onChange);
	};
}

/** Expanded workspace IDs for the global mobile drawer's All (Projects & Sessions) tree. */
export function useExpandedWorkspaces() {
	const expanded = useSyncExternalStore(subscribeExpanded, getExpandedSnapshot, () => EMPTY_SET);
	const toggle = useCallback((workspace: WorkspaceId) => {
		const next = new Set(getExpandedSnapshot());
		if (!next.delete(workspace)) next.add(workspace);
		writeExpanded(next);
	}, []);
	const ensureExpanded = useCallback((workspaces: readonly WorkspaceId[]) => {
		const current = getExpandedSnapshot();
		let changed = false;
		const next = new Set(current);
		for (const id of workspaces) {
			if (!next.has(id)) {
				next.add(id);
				changed = true;
			}
		}
		if (changed) writeExpanded(next);
	}, []);
	return { expanded, toggle, ensureExpanded };
}

const EMPTY_SET: ReadonlySet<string> = new Set();
