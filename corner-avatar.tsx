// Floating corner avatar for coordinator & worker panes: pointer-tracking eyes, click-through, fades when pointer is over it.

import { idOf, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useHeld, useNarrowViewport, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { CoordinatorAvatar } from "./avatars/coordinator-avatar.tsx";
import type { AvatarState } from "./avatars/state.ts";
import { CoordinatorExtras, type CoordinatorId, CoordinatorKind } from "./contract.ts";
import "./corner-avatar.css";

const EXTRAS_MEMBERS = ["extras"] as const;
const INFO = ["info"] as const;
const OWN = { kind: { kind: CoordinatorKind.name }, from: "own" } as const;

export function CornerAvatar({
	coordinator,
	name,
	state = "idle",
}: {
	readonly coordinator: CoordinatorId;
	readonly name: string;
	readonly state?: AvatarState;
}) {
	const hold = useHeld(CoordinatorExtras, { coordinator }, EXTRAS_MEMBERS);
	const narrow = useNarrowViewport();
	const ref = useRef<HTMLDivElement>(null);
	const [faded, setFaded] = useState(false);

	const extras = hold.kind === "ready" ? hold.held.data.extras : undefined;
	const corner = extras?.cornerAvatar ?? "off";
	const avatar = extras?.avatar ?? null;

	useEffect(() => {
		if (!avatar || corner === "off") return;
		const onMove = (e: PointerEvent) => {
			const el = ref.current;
			if (!el) return;
			const r = el.getBoundingClientRect();
			const inside =
				e.clientX >= r.left - 8 && e.clientX <= r.right + 8 && e.clientY >= r.top - 8 && e.clientY <= r.bottom + 8;
			setFaded(inside);
		};
		window.addEventListener("pointermove", onMove, { passive: true });
		return () => window.removeEventListener("pointermove", onMove);
	}, [avatar, corner]);

	if (!avatar || corner === "off") return null;

	return (
		<div
			className={`coord-corner-avatar ${corner}${faded ? " faded" : ""}`}
			data-coordinator-corner-avatar=""
			ref={ref}
		>
			<CoordinatorAvatar avatar={avatar} name={name} size={narrow ? 64 : 96} state={state} track />
		</div>
	);
}

/** Shows the parent Coordinator's corner avatar when a coordinator or worker session is viewed inside the Coding app. */
export function SessionCornerAvatar({ session }: { readonly session: SessionId }) {
	const ws = useWorkspace(session, INFO);
	const info = ws.kind === "ready" ? ws.held.data.info : undefined;
	const parentId = info?.present ? info.parent : null;
	if (!parentId) return null;
	return <ParentCornerAvatar name={info?.present ? info.name : "Coordinator"} parentId={parentId} />;
}

function ParentCornerAvatar({ parentId, name }: { readonly parentId: WorkspaceId; readonly name: string }) {
	const things = useThings(parentId, OWN);
	const coordinator =
		things.kind === "ready"
			? things.rows.map((row) => idOf(CoordinatorKind, row)).find((id) => id !== undefined)
			: undefined;
	if (!coordinator) return null;
	return <CornerAvatar coordinator={coordinator} name={name} />;
}
