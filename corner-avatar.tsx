// Floating 96px corner avatar for coordinator views: pointer-tracking eyes, click-through, fades when pointer is over it.

import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { CoordinatorAvatar } from "./avatars/coordinator-avatar.tsx";
import type { AvatarState } from "./avatars/state.ts";
import { CoordinatorExtras, type CoordinatorId } from "./contract.ts";
import "./corner-avatar.css";

const EXTRAS_MEMBERS = ["extras"] as const;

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
			<CoordinatorAvatar avatar={avatar} name={name} size={96} state={state} track />
		</div>
	);
}
