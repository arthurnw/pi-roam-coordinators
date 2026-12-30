// The Files tab: discovers `pi.files`'s side entry from `SessionParts` (when enabled) and renders the coordinator's
// own session file browser inside the panel without hard-coupling to `pi.files`.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { type OnPiece, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type SessionPart, SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import styles from "./app.module.css";
import { HoldState } from "./hold-state.tsx";
import { messages } from "./messages.ts";

/** The `pi.files` Files pane side entry's part id in `SessionParts`. */
export const FILES_PART = "pi.files.pane";

type SidePart = Extract<SessionPart, { readonly slot: "side" }>;

/** The `pi.files` Files pane side entry when the plugin is enabled, else `undefined`. */
export function useFilesPart(): SidePart | undefined {
	const parts = useRegistry(SessionParts);
	return useMemo(
		() => parts?.find((entry): entry is SidePart => entry.slot === "side" && entry.part === FILES_PART),
		[parts],
	);
}

/** The coordinator's own session file browser, mounted via `pi.files`'s side entry. */
export function FilesTab({
	session,
	piece,
	onPiece,
}: {
	readonly session: SessionId | null;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
}) {
	const { t } = useMessages(messages);
	const part = useFilesPart();
	if (part === undefined) return null;
	if (session === null) return <p className={styles.quiet}>{t("preparing")}</p>;
	return <FilesTabReady key={session} onPiece={onPiece} part={part} piece={piece} session={session} />;
}

function FilesTabReady({
	part,
	session,
	piece,
	onPiece,
}: {
	readonly part: SidePart;
	readonly session: SessionId;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
}) {
	const main = useMainConversation(session);
	if (main.kind !== "ready") return <HoldState hold={main} />;
	const Component = part.component;
	return (
		<div className={styles.filesTab} data-coordinator-files="">
			<Component conversation={main.main} onPiece={onPiece} piece={piece} session={session} />
		</div>
	);
}
