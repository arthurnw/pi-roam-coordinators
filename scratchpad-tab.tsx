// The Scratchpad tab: discovers `anw.scratchpad`'s side entry from `SessionParts` (when enabled) and renders the
// coordinator's own session scratchpad inside the panel without hard-coupling to `anw.scratchpad`.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type SessionPart, SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import styles from "./app.module.css";
import { HoldState } from "./hold-state.tsx";
import { messages } from "./messages.ts";

/** The `anw.scratchpad` side entry's part id in `SessionParts`. */
const SCRATCHPAD_PART = "anw.scratchpad.pane";

type SidePart = Extract<SessionPart, { readonly slot: "side" }>;

/** The `anw.scratchpad` side entry when the plugin is enabled, else `undefined`. */
export function useScratchpadPart(): SidePart | undefined {
	const parts = useRegistry(SessionParts);
	return useMemo(
		() => parts?.find((entry): entry is SidePart => entry.slot === "side" && entry.part === SCRATCHPAD_PART),
		[parts],
	);
}

const NO_PIECE: readonly string[] = [];
const NO_ON_PIECE = () => undefined;

/** The coordinator's own session scratchpad, mounted via `anw.scratchpad`'s side entry. */
export function ScratchpadTab({ session }: { readonly session: SessionId | null }) {
	const { t } = useMessages(messages);
	const part = useScratchpadPart();
	if (part === undefined) return null;
	if (session === null) return <p className={styles.quiet}>{t("preparing")}</p>;
	return <ScratchpadTabReady part={part} session={session} />;
}

function ScratchpadTabReady({ part, session }: { readonly part: SidePart; readonly session: SessionId }) {
	const main = useMainConversation(session);
	if (main.kind !== "ready") return <HoldState hold={main} />;
	const Component = part.component;
	return (
		<div className={styles.scratchpad} data-coordinator-scratchpad="">
			<Component conversation={main.main} onPiece={NO_ON_PIECE} piece={NO_PIECE} session={session} />
		</div>
	);
}
