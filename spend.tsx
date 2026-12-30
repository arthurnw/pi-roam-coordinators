// Quiet total spend trigger in the Coordinator workspace title bar and its breakdown popover:
// rolls up `SessionSpend` across the coordinator's own session + active/resolved child threads + archived child threads.

import { Skeleton } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionSpend } from "@earendil-works/pi-roam/v1/sessions";
import { Popover, useHeld, useHeldEach, useLinks, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { CoordinatorArchivedSpend } from "./contract.ts";
import { GROUPS } from "./groups.ts";
import { costFigure, messages } from "./messages.ts";
import styles from "./spend.module.css";
import { type ArchivedHoldState, rollupSpend, type SpendHoldState, type SpendSession } from "./spend-rollup.ts";
import type { ThreadsHeld } from "./threads-held.ts";

/** What the spend rollup reads of each session's `SessionSpend`. */
const SPEND_READ = ["spend"] as const;

/** What the spend rollup reads of `CoordinatorArchivedSpend`. */
const ARCHIVED_SPEND_READ = ["archived"] as const;

type PartKey = "input" | "output" | "read" | "written";

/**
 * Total spend trigger + breakdown popover for a Coordinator workspace.
 * Sums `SessionSpend` across the coordinator's own session and every visible child thread session.
 */
export function CoordinatorSpend({
	workspace,
	own,
	threads,
}: {
	readonly workspace: WorkspaceId;
	readonly own: SessionId | null;
	readonly threads: ThreadsHeld;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const popup = usePopup();

	const sessions = useMemo<readonly SpendSession[]>(() => {
		const list: SpendSession[] = [];
		if (own !== null) {
			list.push({
				session: own,
				name: t("spendCoordinatorChat"),
				isCoordinator: true,
				resolved: false,
			});
		}
		if (threads.kind === "ready") {
			for (const group of GROUPS) {
				const rows = threads.groups.get(group);
				if (rows === undefined) continue;
				for (const thread of rows) {
					list.push({
						session: thread.session,
						name: thread.name,
						isCoordinator: false,
						resolved: group === "resolved",
					});
				}
			}
		}
		return list;
	}, [own, threads, t]);

	const params = useMemo(() => sessions.map(({ session }) => ({ session })), [sessions]);
	const holds = useHeldEach(SessionSpend, params, SPEND_READ);
	const archivedHold = useHeld(CoordinatorArchivedSpend, { workspace }, ARCHIVED_SPEND_READ);

	const summary = useMemo(() => {
		const states: SpendHoldState[] = holds.map((hold) => {
			if (hold.kind === "ready") return { kind: "ready", spend: hold.held.data.spend };
			if (hold.kind === "loading") return { kind: "loading" };
			if (hold.kind === "unavailable") return { kind: "unavailable" };
			return { kind: "failed" };
		});
		const archivedState: ArchivedHoldState =
			archivedHold.kind === "ready"
				? { kind: "ready", archived: archivedHold.held.data.archived }
				: archivedHold.kind === "loading"
					? { kind: "loading" }
					: archivedHold.kind === "unavailable"
						? { kind: "unavailable" }
						: { kind: "failed" };
		return rollupSpend(sessions, states, archivedState);
	}, [sessions, holds, archivedHold]);

	if (sessions.length === 0 && summary.archived === null) return null;

	const hasFigure = summary.readyCount > 0 || summary.archived !== null;
	const initialLoading = !hasFigure && summary.loadingCount > 0;
	const allMissing = !hasFigure && summary.loadingCount === 0;
	const { costs } = summary;
	const money = (amount: number) => (!hasFigure ? t("noFigure") : t("money", amount));
	const parts: readonly { readonly key: PartKey; readonly label: string; readonly value: number }[] = [
		{ key: "input", label: t("spendInput"), value: costs.input },
		{ key: "output", label: t("spendOutput"), value: costs.output },
		{ key: "read", label: t("spendCacheRead"), value: costs.cacheRead },
		{ key: "written", label: t("spendCacheWrite"), value: costs.cacheWrite },
	];

	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				aria-label={!hasFigure ? t("spendName") : t("spendFigureName", costs.total)}
				className={styles.trigger}
				data-coordinator-spend=""
			>
				{allMissing ? (
					<span>{t("noFigure")}</span>
				) : initialLoading ? (
					<Skeleton loading>$0.00</Skeleton>
				) : (
					<span>{costFigure(t, costs.total)}</span>
				)}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" side="bottom" sideOffset={4}>
					<Popover.Popup data-coordinator-spend-detail="">
						<section className={styles.section}>
							<header className={styles.head}>
								<Popover.Title>{t("spendTitle")}</Popover.Title>
								<span className={styles.headline} data-coordinator-spend-total="">
									{money(costs.total)}
								</span>
							</header>
							<span aria-hidden className={styles.bar}>
								{costs.total > 0
									? parts.map((part) =>
											part.value > 0 ? (
												<span
													data-part={part.key}
													key={part.key}
													style={{ flexGrow: part.value / costs.total }}
												/>
											) : null,
										)
									: null}
							</span>
							<dl className={styles.rows}>
								{parts.map((part) => (
									<div data-part={part.key} key={part.key}>
										<dt>{part.label}</dt>
										<dd>{money(part.value)}</dd>
									</div>
								))}
							</dl>
							{summary.loadingCount > 0 ? (
								<p className={styles.note}>{t("spendLoadingCount", summary.loadingCount)}</p>
							) : null}
						</section>
						<section className={styles.sessions}>
							<h3 className={styles.heading}>{t("spendSessions")}</h3>
							<ul>
								{summary.rows.map((row) => {
									const href = row.isCoordinator
										? links.href({ kind: "workspace", workspace })
										: links.href({ kind: "workspace", workspace: row.session });
									const costText =
										row.state === "ready"
											? t("money", row.costs.total)
											: row.state === "loading"
												? "…"
												: t("noFigure");
									return (
										<li key={row.session}>
											<a
												className={styles.sessionLink}
												data-coordinator-spend-session={row.session}
												href={href}
												onClick={() => popup.onOpenChange(false)}
											>
												<span className={styles.sessionName}>{row.name}</span>
												{row.resolved ? <span className={styles.sessionTag}>{t("resolved")}</span> : null}
												<span
													className={row.state === "ready" ? styles.sessionCost : styles.sessionCostMuted}
												>
													{costText}
												</span>
											</a>
										</li>
									);
								})}
								{summary.archived !== null ? (
									<li className={styles.archivedRow} data-coordinator-spend-archived="">
										<span className={styles.sessionName}>{t("spendArchived", summary.archived.count)}</span>
										<span className={styles.sessionCostMuted}>
											{t("money", summary.archived.costs.total)}
										</span>
									</li>
								) : null}
							</ul>
						</section>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
