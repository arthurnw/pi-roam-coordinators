// Per-coordinator extras persisted in ~/.config/pi/coordinators/extras.json and served live via CoordinatorExtras.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	type Admission,
	allow,
	type defineFacet,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import {
	CORNER_POSITIONS,
	CoordinatorExtras,
	type CoordinatorExtrasData,
	type CoordinatorId,
	type CornerPosition,
	DEFAULT_COORDINATOR_EXTRAS,
	WORKTREE_MODES,
	type WorktreeMode,
} from "./contract.ts";
import { messages } from "./messages.ts";

const ALLOWED: Admission<Record<string, never>> = allow({});
const DENIED: Admission<never> = deny("coordinators: access denied", messages.message("guestNote"));

function extrasFilePath(): string {
	const xdg = process.env.XDG_CONFIG_HOME?.trim();
	const base = xdg || path.join(os.homedir(), ".config");
	return path.join(base, "pi", "coordinators", "extras.json");
}

function readAll(): Record<string, CoordinatorExtrasData> {
	try {
		const raw = JSON.parse(fs.readFileSync(extrasFilePath(), "utf8")) as Record<string, Record<string, unknown>>;
		const out: Record<string, CoordinatorExtrasData> = {};
		for (const [id, v] of Object.entries(raw)) {
			if (!v || typeof v !== "object") continue;
			const corner = CORNER_POSITIONS.includes(v.cornerAvatar as CornerPosition)
				? (v.cornerAvatar as CornerPosition)
				: DEFAULT_COORDINATOR_EXTRAS.cornerAvatar;
			const legacyBool =
				typeof v.worktreePerThread === "boolean"
					? v.worktreePerThread
					: DEFAULT_COORDINATOR_EXTRAS.worktreePerThread;
			const worktreeMode: WorktreeMode = WORKTREE_MODES.includes(v.worktreeMode as WorktreeMode)
				? (v.worktreeMode as WorktreeMode)
				: legacyBool
					? "detached"
					: "off";
			out[id] = {
				worktreePerThread: worktreeMode !== "off",
				worktreeMode,
				worktreeRoot:
					typeof v.worktreeRoot === "string" && v.worktreeRoot.trim().length > 0
						? v.worktreeRoot.trim()
						: DEFAULT_COORDINATOR_EXTRAS.worktreeRoot,
				branchPrefix: typeof v.branchPrefix === "string" ? v.branchPrefix.trim() : "",
				postCreateCommand: typeof v.postCreateCommand === "string" ? v.postCreateCommand.trim() : "",
				writeGuard: typeof v.writeGuard === "boolean" ? v.writeGuard : DEFAULT_COORDINATOR_EXTRAS.writeGuard,
				avatar: typeof v.avatar === "string" && v.avatar.length > 0 ? v.avatar : null,
				cornerAvatar: corner,
			};
		}
		return out;
	} catch {
		return {};
	}
}

function writeAll(all: Record<string, CoordinatorExtrasData>): void {
	const file = extrasFilePath();
	fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
	const tmp = `${file}.tmp.${process.pid}`;
	fs.writeFileSync(tmp, `${JSON.stringify(all, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
	fs.renameSync(tmp, file);
}

let cache: Record<string, CoordinatorExtrasData> | null = null;
const listeners = new Map<string, Set<(next: CoordinatorExtrasData) => void>>();

function store(): Record<string, CoordinatorExtrasData> {
	if (!cache) cache = readAll();
	return cache;
}

export function getExtras(coordinator: CoordinatorId): CoordinatorExtrasData {
	return store()[coordinator] ?? DEFAULT_COORDINATOR_EXTRAS;
}

export function updateExtras(coordinator: CoordinatorId, patch: Partial<CoordinatorExtrasData>): CoordinatorExtrasData {
	const prev = getExtras(coordinator);
	let worktreeMode: WorktreeMode = prev.worktreeMode;
	if (patch.worktreeMode !== undefined) {
		worktreeMode = patch.worktreeMode;
	} else if (patch.worktreePerThread !== undefined) {
		worktreeMode = patch.worktreePerThread ? (prev.worktreeMode === "off" ? "detached" : prev.worktreeMode) : "off";
	}
	const next: CoordinatorExtrasData = {
		worktreePerThread: worktreeMode !== "off",
		worktreeMode,
		worktreeRoot:
			patch.worktreeRoot !== undefined
				? patch.worktreeRoot.trim() || DEFAULT_COORDINATOR_EXTRAS.worktreeRoot
				: prev.worktreeRoot,
		branchPrefix: patch.branchPrefix !== undefined ? patch.branchPrefix.trim() : prev.branchPrefix,
		postCreateCommand:
			patch.postCreateCommand !== undefined ? patch.postCreateCommand.trim() : prev.postCreateCommand,
		writeGuard: patch.writeGuard ?? prev.writeGuard,
		avatar: patch.avatar !== undefined ? patch.avatar : prev.avatar,
		cornerAvatar: patch.cornerAvatar ?? prev.cornerAvatar,
	};
	const all = { ...store(), [coordinator]: next };
	cache = all;
	writeAll(all);
	const set = listeners.get(coordinator);
	if (set) {
		for (const fn of set) fn(next);
	}
	return next;
}

export function serveExtras(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		CoordinatorExtras,
		({ coordinator }, _principal, _admitted, objSelf) => {
			const state = objSelf.writable<CoordinatorExtrasData>(getExtras(coordinator));
			const onUpdate = (next: CoordinatorExtrasData) => state.set(next);
			objSelf.open(
				async () => {
					let set = listeners.get(coordinator);
					if (!set) {
						set = new Set();
						listeners.set(coordinator, set);
					}
					set.add(onUpdate);
					return set;
				},
				(set) => {
					set.delete(onUpdate);
					if (set.size === 0) listeners.delete(coordinator);
				},
			);
			return {
				extras: objSelf.derive([state], ([v]) => v),
				update: async (patch) => updateExtras(coordinator, patch),
			};
		},
		{
			admit: (_params, principal, admitSelf): Watchable<Admission<Record<string, never>>> =>
				admitSelf.derive([], () => (principal.kind === "person" || principal.kind === "worker" ? ALLOWED : DENIED)),
		},
	);
}

// Keep unused import check satisfied if defineFacet isn't needed directly here.
export type _ExtrasFacet = typeof defineFacet;
