// Renders a coordinator's avatar: one of the 16 animated SVG gallery avatars (`gallery:<id>`),
// an uploaded/remote image URL, an emoji, or a fallback initial.

import { AnimatedAvatar } from "./animated-avatar.tsx";
import { galleryId } from "./ids.ts";
import type { AvatarState } from "./state.ts";

const isImageUrl = (value: string) => /^(https?:\/\/|data:image\/)/i.test(value);

export function CoordinatorAvatar({
	avatar,
	name,
	size = 24,
	state = "idle",
	track = false,
	className,
}: {
	readonly avatar: string | null | undefined;
	readonly name: string;
	readonly size?: number;
	readonly state?: AvatarState;
	readonly track?: boolean;
	readonly className?: string;
}) {
	const trimmed = avatar?.trim() ?? "";
	const gid = trimmed ? galleryId(trimmed) : null;
	if (gid) {
		return <AnimatedAvatar className={className} id={gid} size={size} state={state} track={track} />;
	}
	if (trimmed && isImageUrl(trimmed)) {
		return (
			<img
				alt={name}
				className={className}
				height={size}
				src={trimmed}
				style={{
					width: size,
					height: size,
					borderRadius: "9999px",
					objectFit: "cover",
					flexShrink: 0,
				}}
				width={size}
			/>
		);
	}
	if (trimmed) {
		return (
			<span
				aria-hidden="true"
				className={className}
				style={{
					display: "inline-flex",
					alignItems: "center",
					justifyContent: "center",
					width: size,
					height: size,
					fontSize: Math.round(size * 0.72),
					lineHeight: 1,
					flexShrink: 0,
				}}
			>
				{trimmed}
			</span>
		);
	}
	return (
		<span
			aria-hidden="true"
			className={className}
			style={{
				display: "inline-flex",
				alignItems: "center",
				justifyContent: "center",
				width: size,
				height: size,
				borderRadius: "9999px",
				fontSize: Math.round(size * 0.48),
				fontWeight: 600,
				background: "color-mix(in srgb, currentColor 14%, transparent)",
				flexShrink: 0,
			}}
		>
			{(name.trim()[0] ?? "C").toUpperCase()}
		</span>
	);
}
