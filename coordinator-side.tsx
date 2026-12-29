// A side entry opened from the coordinator's own chat (Steps, compaction summary, handoff note, an open file, etc.):
// rendered in the right panel under the same back bar as other opened views (`panel.tsx`), inside the coordinator's
// `SessionSideProvider` so the transcript's active-run indicator stays in sync.

import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ArrowBackIcon, type OnPiece, useMessages, useMessageText } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SessionPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import styles from "./app.module.css";
import { HoldState } from "./hold-state.tsx";
import { messages } from "./messages.ts";

/** A side entry from `SessionParts`. */
export type SidePart = Extract<SessionPart, { readonly slot: "side" }>;

/** One side entry currently open for the coordinator's own session. */
export type OpenSidePart = {
	readonly part: string;
	readonly piece: readonly string[];
};

/** Renders `entry` for the coordinator's own `session` under a back bar. */
export function CoordinatorSidePane({
	entry,
	session,
	piece,
	onPiece,
	onClose,
}: {
	readonly entry: SidePart;
	readonly session: SessionId;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const main = useMainConversation(session);
	const [reportedName, setReportedName] = useState<string | undefined>();
	const TabName = entry.tabName;
	const Component = entry.component;
	const title = reportedName ?? entry.tabTitle(piece) ?? text(entry.title);
	return (
		<div className={styles.panel} data-coordinator-side-part={entry.part}>
			{TabName === undefined ? null : <TabName onName={setReportedName} piece={piece} session={session} />}
			<div className={styles.bar}>
				<IconButton aria-label={t("back")} data-coordinator-back="" hierarchy="tertiary" onClick={onClose}>
					<ArrowBackIcon />
				</IconButton>
				<span className={styles.barName}>{title}</span>
			</div>
			<div className={styles.sidePartBody}>
				{main.kind !== "ready" ? (
					<HoldState hold={main} />
				) : (
					<Component conversation={main.main} onPiece={onPiece} piece={piece} session={session} />
				)}
			</div>
		</div>
	);
}
