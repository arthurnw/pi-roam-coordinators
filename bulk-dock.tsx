// Bottom-docked bulk-selection action bar for the Coordinator threads overview.

import { Button } from "@earendil-works/elanor-react";
import { ArchiveIcon, CheckIcon, RestartAltIcon, TaskAltIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "./app.module.css";
import { messages } from "./messages.ts";

export type BulkDockProps = {
	readonly selectedCount: number;
	readonly allVisibleSelected: boolean;
	readonly resolvableCount: number;
	readonly reopenableCount: number;
	readonly readableCount: number;
	readonly canResolve: boolean;
	readonly canMarkRead: boolean;
	readonly canArchive: boolean;
	readonly confirmArchive: boolean;
	readonly pending: boolean;
	readonly onSelectAll: () => void;
	readonly onClear: () => void;
	readonly onDone: () => void;
	readonly onResolve: () => void;
	readonly onReopen: () => void;
	readonly onMarkRead: () => void;
	readonly onArchiveClick: () => void;
	readonly onArchiveConfirm: () => void;
	readonly onCancelArchive: () => void;
};

/** Bottom-docked selection bar shown while in Select mode so the thread list above never shifts. */
export function BulkDock({
	selectedCount,
	allVisibleSelected,
	resolvableCount,
	reopenableCount,
	readableCount,
	canResolve,
	canMarkRead,
	canArchive,
	confirmArchive,
	pending,
	onSelectAll,
	onClear,
	onDone,
	onResolve,
	onReopen,
	onMarkRead,
	onArchiveClick,
	onArchiveConfirm,
	onCancelArchive,
}: BulkDockProps) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.bulkDock} data-coordinator-bulk-bar="">
			<div className={styles.bulkTop}>
				<div className={styles.bulkMeta}>
					<span className={styles.bulkCount} data-coordinator-bulk-count="">
						{t("selectedCount", selectedCount)}
					</span>
					{!allVisibleSelected ? (
						<Button
							className={styles.barAct}
							data-coordinator-bulk-select-all=""
							density="compact"
							disabled={pending}
							hierarchy="tertiary"
							onClick={onSelectAll}
						>
							{t("selectAll")}
						</Button>
					) : null}
					{selectedCount > 0 ? (
						<Button
							className={styles.barAct}
							data-coordinator-bulk-clear=""
							density="compact"
							disabled={pending}
							hierarchy="tertiary"
							onClick={onClear}
						>
							{t("clearSelection")}
						</Button>
					) : null}
				</div>
				<Button
					className={styles.bulkDone}
					data-coordinator-bulk-done=""
					density="compact"
					disabled={pending}
					hierarchy="tertiary"
					onClick={onDone}
				>
					{t("done")}
				</Button>
			</div>
			{confirmArchive ? (
				<div className={styles.bulkConfirm} data-coordinator-bulk-confirm="" role="alert">
					<span className={styles.bulkConfirmText}>{t("archiveConfirm", selectedCount)}</span>
					<div className={styles.bulkConfirmActs}>
						<Button density="compact" disabled={pending} hierarchy="tertiary" onClick={onCancelArchive}>
							{t("cancel")}
						</Button>
						<Button
							data-coordinator-bulk-archive-confirm=""
							density="compact"
							hierarchy="primary"
							onClick={onArchiveConfirm}
							pending={pending}
							semantic="negative"
						>
							{t("archiveConfirmAction", selectedCount)}
						</Button>
					</div>
				</div>
			) : (
				<div className={styles.bulkActs}>
					{canResolve ? (
						<Button
							data-coordinator-bulk-resolve=""
							density="compact"
							disabled={pending || resolvableCount === 0}
							hierarchy="secondary"
							iconStart={<TaskAltIcon />}
							onClick={onResolve}
						>
							{t("resolve")}
						</Button>
					) : null}
					{canResolve ? (
						<Button
							data-coordinator-bulk-reopen=""
							density="compact"
							disabled={pending || reopenableCount === 0}
							hierarchy="secondary"
							iconStart={<RestartAltIcon />}
							onClick={onReopen}
						>
							{t("reopen")}
						</Button>
					) : null}
					{canMarkRead ? (
						<Button
							data-coordinator-bulk-mark-read=""
							density="compact"
							disabled={pending || readableCount === 0}
							hierarchy="secondary"
							iconStart={<CheckIcon />}
							onClick={onMarkRead}
						>
							{t("markRead")}
						</Button>
					) : null}
					{canArchive ? (
						<Button
							className={styles.bulkArchive}
							data-coordinator-bulk-archive=""
							density="compact"
							disabled={pending || selectedCount === 0}
							hierarchy="secondary"
							iconStart={<ArchiveIcon />}
							onClick={onArchiveClick}
							semantic="negative"
						>
							{t("archive")}
						</Button>
					) : null}
				</div>
			)}
		</div>
	);
}
