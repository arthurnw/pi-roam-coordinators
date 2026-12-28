// Floating corner avatar for coordinator & worker panes: pointer-tracking eyes, click-through, fades when pointer is over it.

import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useHeld, useNarrowViewport, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CoordinatorAvatar } from "./avatars/coordinator-avatar.tsx";
import type { AvatarState } from "./avatars/state.ts";
import { CoordinatorApp, CoordinatorExtras, type CoordinatorId, CoordinatorKind } from "./contract.ts";
import "./corner-avatar.css";

const EXTRAS_MEMBERS = ["extras"] as const;
const INFO = ["info"] as const;
const OWN = { kind: CoordinatorKind, from: "here" } as const;

export type CornerPlacement = "coordinator" | "panel" | "session";

let coordinatorScreens = 0;
const screenListeners = new Set<() => void>();

function notifyScreenListeners() {
	for (const fn of screenListeners) fn();
}

function subscribeCoordinatorScreen(onChange: () => void) {
	screenListeners.add(onChange);
	return () => {
		screenListeners.delete(onChange);
	};
}

function isInCoordinatorScreen() {
	return coordinatorScreens > 0;
}

/** Marks that the Coordinator app's own screen is mounted so the page-level session hold doesn't render a second avatar. */
export function useMarkCoordinatorScreen() {
	useEffect(() => {
		coordinatorScreens += 1;
		notifyScreenListeners();
		return () => {
			coordinatorScreens -= 1;
			notifyScreenListeners();
		};
	}, []);
}

export function CornerAvatar({
	coordinator,
	name,
	state = "idle",
	placement = "coordinator",
}: {
	readonly coordinator: CoordinatorId;
	readonly name: string;
	readonly state?: AvatarState;
	readonly placement?: CornerPlacement;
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

	const node = (
		<div
			className={`coord-corner-avatar ${corner} ${placement}${faded ? " faded" : ""}`}
			data-coordinator-corner-avatar={placement}
			ref={ref}
		>
			<CoordinatorAvatar avatar={avatar} name={name} size={narrow ? 56 : 96} state={state} track />
		</div>
	);

	return typeof document !== "undefined" ? createPortal(node, document.body) : node;
}

/**
 * Page-level hold that shows the parent Coordinator's corner avatar when a coordinator or worker session is viewed
 * outside the Coordinator app (for example inside the Coding app).
 */
export function SessionCornerAvatarHold() {
	const inCoordinatorScreen = useSyncExternalStore(subscribeCoordinatorScreen, isInCoordinatorScreen, () => false);
	const route = useRoute();
	if (inCoordinatorScreen) return null;
	if (route.kind !== "target") return null;
	if (route.face.kind === "settings") return null;
	if (route.face.kind === "app" && route.face.app === CoordinatorApp) return null;
	const parentId = route.path.length >= 2 ? route.path[route.path.length - 2] : undefined;
	if (!parentId) return null;
	return <ParentCornerAvatar parentId={parentId} />;
}

function ParentCornerAvatar({ parentId }: { readonly parentId: WorkspaceId }) {
	const things = useThings(parentId, OWN);
	const ws = useWorkspace(parentId, INFO);
	const coordinator =
		things.kind === "ready"
			? things.rows.map((row) => idOf(CoordinatorKind, row)).find((id) => id !== undefined)
			: undefined;
	if (!coordinator) return null;
	const name = ws.kind === "ready" && ws.held.data.info.present ? ws.held.data.info.name : "Coordinator";
	return <CornerAvatar coordinator={coordinator} name={name} placement="session" />;
}
