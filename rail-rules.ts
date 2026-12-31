// Pure rules for how `anw.coordinators` integrates with `anw.rail`'s workspace tree:
// - Hide each CoordinatedWorkspace's internal `ownSession` from the tree while keeping worker threads visible.
// - Offer "Open chat in Coding" on a CoordinatedWorkspace row once its `ownSession` is known.
// - Never offer "Promote to coordinator" on a coordinator's own session.

import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { RailRowContext } from "anw-rail/contract.web";
import { CoordinatedWorkspace } from "./contract.ts";

/** Returns the coordinator's internal own session workspace ID when present in `row.summary`. */
export function coordinatorOwnSession(row: RailRowContext): WorkspaceId | undefined {
	const own = row.summary?.session;
	return typeof own === "string" && own !== "" ? (own as WorkspaceId) : undefined;
}

/** Returns the coordinator's internal own session workspace ID so `anw.rail` omits it from the tree. */
export function hiddenCoordinatorChildren(row: RailRowContext): readonly WorkspaceId[] {
	const own = coordinatorOwnSession(row);
	return own === undefined ? [] : [own];
}

/** Returns whether "Open chat in Coding" should be offered for a Coordinator row. */
export function canOpenCoordinatorChatInCoding(row: RailRowContext): boolean {
	return row.workspaceKind === CoordinatedWorkspace.name && coordinatorOwnSession(row) !== undefined;
}

/**
 * Returns whether "Promote to coordinator" should be offered for a rail row:
 * - Only session rows nested under a parent workspace (`path.length >= 2`).
 * - Never a coordinator's own session (and never a session under a CoordinatedWorkspace whose own
 *   session summary isn't known yet, to avoid flashing the action on `ownSession`).
 */
export function canPromoteToCoordinator(row: RailRowContext): boolean {
	if (row.workspaceKind !== SessionWorkspace.name || row.path.length < 2) return false;
	if (row.parentKind === CoordinatedWorkspace.name) {
		const own = row.parentSummary?.session;
		if (typeof own !== "string" || own === "") return false;
		if (sessionOf(row.workspace) === own) return false;
	}
	return true;
}
