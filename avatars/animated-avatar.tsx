import { type CSSProperties, useEffect, useId, useMemo, useRef, useState } from "react";
import "./avatars.css";
import { ask, GALLERY } from "./gallery.ts";
import type { GalleryId } from "./ids.ts";
import type { AvatarState } from "./state.ts";
import { trackAvatar } from "./tracker.ts";

const seconds = (min: number, max: number) => `${(min + Math.random() * (max - min)).toFixed(2)}s`;

/**
 * A gallery avatar drawn as inline SVG. Not cropped: motion can leave the box.
 * `track` turns the eyes toward the pointer.
 */
export function AnimatedAvatar({
	id,
	size,
	state = "idle",
	track = false,
	className,
}: {
	readonly id: GalleryId;
	readonly size?: number;
	readonly state?: AvatarState;
	readonly track?: boolean;
	readonly className?: string;
}) {
	const def = GALLERY[id];
	const uid = useId().replace(/[^A-Za-z0-9_-]/g, "");
	const ref = useRef<SVGSVGElement>(null);
	const [timing] = useState(
		() => ({ "--bd": `-${seconds(0, 6)}`, "--blink": seconds(4, 7), "--ph": `-${seconds(0, 3)}` }) as CSSProperties,
	);
	const markup = useMemo(() => ({ __html: def.body(uid) + ask(def.style) }), [def, uid]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-bind `.track` element when avatar `id` swaps SVG markup.
	useEffect(() => (track && ref.current ? trackAvatar(ref.current) : undefined), [track, id]);
	const box = size ?? "1em";
	return (
		<svg
			aria-hidden="true"
			className={`bb-av av-${def.style} av-${def.id} st-${state}${className ? ` ${className}` : ""}`}
			// biome-ignore lint/security/noDangerouslySetInnerHtml: static SVG gallery markup
			dangerouslySetInnerHTML={markup}
			height={box}
			ref={ref}
			style={timing}
			viewBox="0 0 96 96"
			width={box}
		/>
	);
}
