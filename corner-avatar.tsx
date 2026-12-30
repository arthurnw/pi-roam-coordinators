// Floating corner avatar anchored to the active session's transcript pane: pointer-tracking eyes, click-through, fades when pointer is over it.

import { idOf, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useNarrowViewport, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useModalRouteView, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CoordinatorAvatar } from "./avatars/coordinator-avatar.tsx";
import type { AvatarState } from "./avatars/state.ts";
import { CoordinatorApp, CoordinatorExtras, type CoordinatorId, CoordinatorKind } from "./contract.ts";
import { useWorkspaceAvatarState } from "./threads-held.ts";
import "./corner-avatar.css";

const EXTRAS_MEMBERS = ["extras"] as const;
const INFO = ["info"] as const;
const OWN = { kind: CoordinatorKind, from: "here" } as const;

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

/** Finds the non-scrolling, positioned transcript list container (`.list`) for `session`. */
function findTranscriptHost(session: SessionId): HTMLElement | null {
	if (typeof document === "undefined") return null;
	const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(session) : session;
	const scroller =
		document.querySelector(`[data-transcript-session="${escaped}"] [data-transcript-scroller]`) ??
		document.querySelector(`[data-coding-session="${escaped}"] [data-transcript-scroller]`);
	return scroller?.parentElement ?? null;
}

export function CornerAvatar({
	coordinator,
	name,
	session,
	state = "idle",
}: {
	readonly coordinator: CoordinatorId;
	readonly name: string;
	readonly session: SessionId | null;
	readonly state?: AvatarState;
}) {
	const hold = useHeld(CoordinatorExtras, { coordinator }, EXTRAS_MEMBERS);
	const narrow = useNarrowViewport();
	const modal = useModalRouteView();
	const ref = useRef<HTMLDivElement>(null);
	const [faded, setFaded] = useState(false);
	const [portalState, setPortalState] = useState<{
		readonly session: SessionId | null;
		readonly el: HTMLElement | null;
	}>(() => ({
		session,
		el: session ? findTranscriptHost(session) : null,
	}));

	const extras = hold.kind === "ready" ? hold.held.data.extras : undefined;
	const corner = extras?.cornerAvatar ?? "off";
	const avatar = extras?.avatar ?? null;
	const visible = Boolean(avatar) && corner !== "off" && modal.kind === "none" && session !== null;
	const target = portalState.session === session && portalState.el?.isConnected ? portalState.el : null;

	useEffect(() => {
		if (!visible || !session || typeof document === "undefined") {
			setPortalState({ session: null, el: null });
			return;
		}
		const existing = findTranscriptHost(session);
		if (existing) {
			setPortalState((prev) =>
				prev.session === session && prev.el === existing ? prev : { session, el: existing },
			);
			return;
		}
		setPortalState({ session, el: null });
		const root = document.querySelector("main") ?? document.body;
		let rafId: number | undefined;
		const observer = new MutationObserver(() => {
			if (rafId !== undefined) return;
			rafId = requestAnimationFrame(() => {
				rafId = undefined;
				const found = findTranscriptHost(session);
				if (found) {
					setPortalState({ session, el: found });
					observer.disconnect();
				}
			});
		});
		observer.observe(root, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			if (rafId !== undefined) cancelAnimationFrame(rafId);
		};
	}, [session, visible]);

	useEffect(() => {
		if (!visible || !target) return;
		let rafId: number | undefined;
		let lastX = 0;
		let lastY = 0;
		const onMove = (e: PointerEvent) => {
			lastX = e.clientX;
			lastY = e.clientY;
			if (rafId !== undefined) return;
			rafId = requestAnimationFrame(() => {
				rafId = undefined;
				const el = ref.current;
				if (!el) return;
				const r = el.getBoundingClientRect();
				const inside = lastX >= r.left - 8 && lastX <= r.right + 8 && lastY >= r.top - 8 && lastY <= r.bottom + 8;
				setFaded(inside);
			});
		};
		window.addEventListener("pointermove", onMove, { passive: true });
		return () => {
			window.removeEventListener("pointermove", onMove);
			if (rafId !== undefined) cancelAnimationFrame(rafId);
		};
	}, [visible, target]);

	if (!visible || !target) return null;

	return createPortal(
		<div
			className={`coord-corner-avatar ${corner}${faded ? " faded" : ""}`}
			data-coordinator-corner-avatar=""
			ref={ref}
		>
			<CoordinatorAvatar avatar={avatar} name={name} size={narrow ? 56 : 96} state={state} track />
		</div>,
		target,
	);
}

/**
 * Page-level hold that shows the parent Coordinator's corner avatar when a coordinator or worker session is viewed
 * outside the Coordinator app (for example inside the Coding app).
 */
export function SessionCornerAvatarHold() {
	const inCoordinatorScreen = useSyncExternalStore(subscribeCoordinatorScreen, isInCoordinatorScreen, () => false);
	const route = useRoute();
	const modal = useModalRouteView();
	if (inCoordinatorScreen || modal.kind !== "none") return null;
	if (route.kind !== "target") return null;
	if (route.target.kind !== "workspace") return null;
	if (route.face.kind === "settings") return null;
	if (route.face.kind === "app" && route.face.app === CoordinatorApp) return null;
	const parentId = route.path.length >= 2 ? route.path[route.path.length - 2] : undefined;
	if (!parentId) return null;
	return <SessionWorkspaceCornerAvatar parentId={parentId} workspace={route.target.workspace} />;
}

function SessionWorkspaceCornerAvatar({
	workspace,
	parentId,
}: {
	readonly workspace: WorkspaceId;
	readonly parentId: WorkspaceId;
}) {
	const target = useWorkspace(workspace, INFO);
	const isSession =
		target.kind === "ready" && target.held.data.info.present && target.held.data.info.kind === SessionWorkspace.name;
	if (!isSession) return null;
	return <ParentCornerAvatar parentId={parentId} session={workspace as SessionId} />;
}

function ParentCornerAvatar({ parentId, session }: { readonly parentId: WorkspaceId; readonly session: SessionId }) {
	const things = useThings(parentId, OWN);
	const ws = useWorkspace(parentId, INFO);
	const coordinator =
		things.kind === "ready"
			? things.rows.map((row) => idOf(CoordinatorKind, row)).find((id) => id !== undefined)
			: undefined;
	const state = useWorkspaceAvatarState(parentId, coordinator);
	if (!coordinator) return null;
	const name = ws.kind === "ready" && ws.held.data.info.present ? ws.held.data.info.name : "Coordinator";
	return <CornerAvatar coordinator={coordinator} name={name} session={session} state={state} />;
}
