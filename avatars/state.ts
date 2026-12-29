export type AvatarState = "idle" | "working" | "unread" | "waiting";

/** Derives a coordinator's combined avatar state from its waiting, working, and unread thread counts. */
export function avatarStateFromCounts(waiting: number, working: number, unread: number): AvatarState {
	if (waiting > 0) return "waiting";
	if (working > 0) return "working";
	if (unread > 0) return "unread";
	return "idle";
}
