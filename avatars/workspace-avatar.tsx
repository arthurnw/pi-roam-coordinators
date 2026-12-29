// Renders a coordinated workspace's configured avatar (from CoordinatorExtras), falling back to CallSplitIcon
// when no avatar is set or while loading. Used in Coordinator home rows and `anw.rail` rows.

import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CallSplitIcon, useHeld, useThings } from "@earendil-works/pi-roam/v1/web";
import type { RailRowContext } from "anw-rail/contract.web";
import { CoordinatorExtras, CoordinatorKind } from "../contract.ts";
import { CoordinatorAvatar } from "./coordinator-avatar.tsx";

const OWN = { kind: CoordinatorKind, from: "here" } as const;
const EXTRAS = ["extras"] as const;

/** Reads the configured avatar string for a coordinated workspace, or null while loading / unset. */
function useWorkspaceAvatar(workspace: WorkspaceId): string | null {
	const things = useThings(workspace, OWN);
	const coordinator =
		things.kind === "ready"
			? things.rows.map((row) => idOf(CoordinatorKind, row)).find((id) => id !== undefined)
			: undefined;
	const hold = useHeld(CoordinatorExtras, coordinator === undefined ? undefined : { coordinator }, EXTRAS);
	if (hold.kind !== "ready") return null;
	const avatar = hold.held.data.extras.avatar?.trim();
	return avatar ? avatar : null;
}

/**
 * Compact avatar for a coordinated workspace row. Falls back to `CallSplitIcon` when no avatar is configured.
 * Pointer tracking is disabled (`track={false}`) to avoid overhead in list rows.
 */
export function WorkspaceAvatar({
	workspace,
	name,
	size,
	className,
}: {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly size: number;
	readonly className?: string;
}) {
	const avatar = useWorkspaceAvatar(workspace);
	if (!avatar) return <CallSplitIcon />;
	return (
		<CoordinatorAvatar avatar={avatar} className={className} name={name} size={size} state="idle" track={false} />
	);
}

/** Leading 20px avatar for `CoordinatedWorkspace` rows in `anw.rail`. */
export function CoordinatorRailIcon({ row }: { readonly row: RailRowContext }) {
	return <WorkspaceAvatar className="coord-rail-tree-avatar" name={row.name} size={20} workspace={row.workspace} />;
}
