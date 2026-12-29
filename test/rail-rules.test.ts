import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { RailRowContext } from "anw-rail/contract.web";
import { CoordinatedWorkspace } from "../contract.ts";
import { canPromoteToCoordinator, hiddenCoordinatorChildren } from "../rail-rules.ts";

function row(overrides: Partial<RailRowContext>): RailRowContext {
	return {
		workspace: "ws-session" as WorkspaceId,
		workspaceKind: SessionWorkspace.name,
		name: "Session",
		path: ["ws-pi" as WorkspaceId, "ws-parent" as WorkspaceId, "ws-session" as WorkspaceId],
		depth: 1,
		open: false,
		active: false,
		parentKind: Project.name,
		parentSummary: null,
		summary: null,
		...overrides,
	};
}

describe("coordinator rail rules", () => {
	it("hides only the coordinator's own session from its children", () => {
		const own = "ws-own" as WorkspaceId;
		assert.deepEqual(
			hiddenCoordinatorChildren(
				row({
					workspace: "ws-coord" as WorkspaceId,
					workspaceKind: CoordinatedWorkspace.name,
					summary: { session: own },
				}),
			),
			[own],
		);
		assert.deepEqual(
			hiddenCoordinatorChildren(
				row({
					workspace: "ws-coord" as WorkspaceId,
					workspaceKind: CoordinatedWorkspace.name,
					summary: { session: "" },
				}),
			),
			[],
		);
		assert.deepEqual(
			hiddenCoordinatorChildren(
				row({
					workspace: "ws-coord" as WorkspaceId,
					workspaceKind: CoordinatedWorkspace.name,
					summary: null,
				}),
			),
			[],
		);
	});

	it("allows promoting regular sessions and worker threads, but never a coordinator or its own session", () => {
		const own = "ws-own" as WorkspaceId;
		const thread = "ws-thread" as WorkspaceId;

		// Regular session inside a Project
		assert.equal(canPromoteToCoordinator(row({ parentKind: Project.name })), true);

		// Worker thread inside a CoordinatedWorkspace (distinct from ownSession)
		assert.equal(
			canPromoteToCoordinator(
				row({
					workspace: thread,
					parentKind: CoordinatedWorkspace.name,
					parentSummary: { session: own },
				}),
			),
			true,
		);

		// Coordinator's own session
		assert.equal(
			canPromoteToCoordinator(
				row({
					workspace: own,
					name: "Coordinator",
					parentKind: CoordinatedWorkspace.name,
					parentSummary: { session: own },
				}),
			),
			false,
		);

		// Session under a CoordinatedWorkspace whose summary hasn't loaded yet
		assert.equal(
			canPromoteToCoordinator(
				row({
					workspace: own,
					parentKind: CoordinatedWorkspace.name,
					parentSummary: null,
				}),
			),
			false,
		);

		// CoordinatedWorkspace row itself
		assert.equal(
			canPromoteToCoordinator(
				row({
					workspaceKind: CoordinatedWorkspace.name as KindName,
					parentKind: Project.name,
				}),
			),
			false,
		);

		// Top-level session with no parent in path
		assert.equal(
			canPromoteToCoordinator(
				row({
					path: ["ws-session" as WorkspaceId],
				}),
			),
			false,
		);
	});
});
