// Renders a coordinated workspace's configured avatar (from CoordinatorExtras), falling back to CallSplitIcon
// when no avatar is set or while loading. Used in Coordinator home rows and Coding rail place rows.

import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CallSplitIcon, createPortal, useHeld, useThings } from "@earendil-works/pi-roam/v1/web";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { useLayoutEffect, useRef, useState } from "react";
import { CoordinatedWorkspace, CoordinatorExtras, CoordinatorKind } from "../contract.ts";
import "./coding-rail.css";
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

/**
 * Coding rail row icon for `CoordinatedWorkspace` place rows only (never child session/thread rows).
 * When rendered inside a rail row's fold button, portals the avatar into the sibling `[data-coding-row]` link
 * so the avatar leads the coordinator name (and opens the coordinator on click) while the expand/collapse caret
 * stays on the right side of the name. Outside a fold button (e.g. mobile RowSheet header), renders inline.
 */
export function CoordinatorRailIcon({ row }: { readonly row: RailRow }) {
	if (row.kind !== "workspace" || row.workspaceKind !== CoordinatedWorkspace.name || row.presence.kind !== "present") {
		return (
			<span data-coordinator-rail-icon="">
				<CallSplitIcon />
			</span>
		);
	}
	return <PresentCoordinatorRailIcon name={row.name} workspace={row.workspace} />;
}

function PresentCoordinatorRailIcon({ workspace, name }: { readonly workspace: WorkspaceId; readonly name: string }) {
	const avatar = useWorkspaceAvatar(workspace);
	const markerRef = useRef<HTMLSpanElement>(null);
	const [linkTarget, setLinkTarget] = useState<Element | null>(null);

	useLayoutEffect(() => {
		const marker = markerRef.current;
		if (!marker) return;
		const fold = marker.closest("[data-coding-fold]");
		if (!fold) {
			setLinkTarget(null);
			return;
		}
		const link =
			fold.parentElement?.querySelector(`:scope > [data-coding-row="${workspace}"]`) ??
			fold.parentElement?.querySelector(":scope > [data-coding-row]") ??
			null;
		setLinkTarget(link);
	}, [workspace]);

	const graphic = avatar ? (
		<CoordinatorAvatar avatar={avatar} name={name} size={20} state="idle" track={false} />
	) : (
		<CallSplitIcon />
	);
	const activeTarget = linkTarget?.isConnected ? linkTarget : null;

	return (
		<span data-coordinator-rail-icon="" data-has-avatar={avatar ? "true" : undefined} ref={markerRef}>
			{activeTarget
				? createPortal(
						<span data-coordinator-rail-avatar="" data-has-avatar={avatar ? "true" : undefined}>
							{graphic}
						</span>,
						activeTarget,
					)
				: graphic}
		</span>
	);
}
