// Renders a coordinated workspace's configured avatar (from CoordinatorExtras), falling back to CallSplitIcon
// when no avatar is set or while loading. Used in Coordinator home rows, title bars, and `anw.rail` rows.

import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CallSplitIcon, useHeld, useThings } from "@earendil-works/pi-roam/v1/web";
import type { RailRowContext } from "anw-rail/contract.web";
import { CoordinatorExtras, type CoordinatorId, CoordinatorKind } from "../contract.ts";
import { useThreadsAvatarState, useWorkspaceAvatarState } from "../threads-held.ts";
import type { Waiting } from "../waiting.ts";
import { CoordinatorAvatar } from "./coordinator-avatar.tsx";
import type { AvatarState } from "./state.ts";

const OWN = { kind: CoordinatorKind, from: "here" } as const;
const EXTRAS = ["extras"] as const;

/** Finds the Coordinator thing id directly under `workspace`, or undefined while loading / absent. */
function useWorkspaceCoordinator(workspace: WorkspaceId): CoordinatorId | undefined {
	const things = useThings(workspace, OWN);
	return things.kind === "ready"
		? things.rows.map((row) => idOf(CoordinatorKind, row)).find((id) => id !== undefined)
		: undefined;
}

/** Reads the configured avatar string for a Coordinator, or null while loading / unset. */
function useCoordinatorAvatar(coordinator: CoordinatorId | undefined): string | null {
	const hold = useHeld(CoordinatorExtras, coordinator === undefined ? undefined : { coordinator }, EXTRAS);
	if (hold.kind !== "ready") return null;
	const avatar = hold.held.data.extras.avatar?.trim();
	return avatar ? avatar : null;
}

/**
 * Compact avatar for a coordinated workspace row or title bar. Falls back to `CallSplitIcon` when no avatar is
 * configured. Reflects the coordinator's live combined `AvatarState` (`waiting` → `working` → `unread` → `idle`)
 * unless an explicit `state` is passed by a parent that already computed it. Pointer tracking is disabled
 * (`track={false}`) to avoid overhead in compact slots.
 */
export function WorkspaceAvatar({
	workspace,
	name,
	size,
	state,
	requests,
	className,
}: {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly size: number;
	readonly state?: AvatarState;
	readonly requests?: Waiting;
	readonly className?: string;
}) {
	const coordinator = useWorkspaceCoordinator(workspace);
	const avatar = useCoordinatorAvatar(coordinator);
	if (!avatar) return <CallSplitIcon />;
	if (state !== undefined) {
		return (
			<CoordinatorAvatar avatar={avatar} className={className} name={name} size={size} state={state} track={false} />
		);
	}
	if (requests !== undefined) {
		return (
			<WorkspaceAvatarWithRequests
				avatar={avatar}
				className={className}
				coordinator={coordinator}
				name={name}
				requests={requests}
				size={size}
				workspace={workspace}
			/>
		);
	}
	return (
		<LiveWorkspaceAvatar
			avatar={avatar}
			className={className}
			coordinator={coordinator}
			name={name}
			size={size}
			workspace={workspace}
		/>
	);
}

function WorkspaceAvatarWithRequests({
	workspace,
	coordinator,
	avatar,
	name,
	size,
	requests,
	className,
}: {
	readonly workspace: WorkspaceId;
	readonly coordinator: CoordinatorId | undefined;
	readonly avatar: string;
	readonly name: string;
	readonly size: number;
	readonly requests: Waiting;
	readonly className?: string;
}) {
	const state = useThreadsAvatarState(workspace, coordinator, requests);
	return (
		<CoordinatorAvatar avatar={avatar} className={className} name={name} size={size} state={state} track={false} />
	);
}

function LiveWorkspaceAvatar({
	workspace,
	coordinator,
	avatar,
	name,
	size,
	className,
}: {
	readonly workspace: WorkspaceId;
	readonly coordinator: CoordinatorId | undefined;
	readonly avatar: string;
	readonly name: string;
	readonly size: number;
	readonly className?: string;
}) {
	const state = useWorkspaceAvatarState(workspace, coordinator);
	return (
		<CoordinatorAvatar avatar={avatar} className={className} name={name} size={size} state={state} track={false} />
	);
}

/** Leading 20px avatar for `CoordinatedWorkspace` rows in `anw.rail`. */
export function CoordinatorRailIcon({ row }: { readonly row: RailRowContext }) {
	return <WorkspaceAvatar className="coord-rail-tree-avatar" name={row.name} size={20} workspace={row.workspace} />;
}
