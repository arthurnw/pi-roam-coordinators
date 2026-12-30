// Quiet total spend trigger in the Coordinator workspace title bar and its breakdown popover:
// rolls up spend across the coordinator's own session + active/resolved child threads + archived child threads.
// Child thread spend is read on the server from disk (via `CoordinatorArchivedSpend`) so opening a Coordinator
// never wakes idle/resolved child thread workers; only the already-open coordinator session holds `SessionSpend`.

import { Skeleton } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionSpend } from "@earendil-works/pi-roam/v1/sessions";
import { Popover, useHeld, useLinks, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { CoordinatorArchivedSpend, type SpendCosts } from "./contract.ts";
import { GROUPS } from "./groups.ts";
import { costFigure, messages } from "./messages.ts";
import styles from "./spend.module.css";
import {
	type ArchivedHoldState,
	NO_COSTS,
	rollupSpend,
	type SpendHoldState,
	type SpendSession,
} from "./spend-rollup.ts";
import type { ThreadsHeld } from "./threads-held.ts";

/** What the spend rollup reads of the coordinator's own `SessionSpend`. */
const SPEND_READ = ["spend"] as const;

/** What the spend rollup reads of `CoordinatorArchivedSpend` (both live child sessions and archived total). */
const WORKSPACE_SPEND_READ = ["archived", "live"] as const;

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

	// Only hold `SessionSpend` for the coordinator's own session (already mounted in the Chat pane).
	// All child thread spend (live + archived) comes from the single server-side `CoordinatorArchivedSpend` hold
	// so opening a coordinator with dozens of child threads never wakes idle/resolved worker processes.
	const ownHold = useHeld(SessionSpend, own === null ? undefined : { session: own }, SPEND_READ);
	const workspaceSpendHold = useHeld(CoordinatorArchivedSpend, { workspace }, WORKSPACE_SPEND_READ);

	const summary = useMemo(() => {
		const liveCosts = new Map<SessionId, SpendCosts>();
		if (workspaceSpendHold.kind === "ready") {
			for (const entry of workspaceSpendHold.held.data.live) {
				liveCosts.set(entry.session, entry.costs);
			}
		}

		const states: SpendHoldState[] = sessions.map((item) => {
			if (item.isCoordinator) {
				if (ownHold.kind === "ready" && ownHold.held.data.spend !== null) {
					return { kind: "ready", spend: ownHold.held.data.spend };
				}
				const diskCosts = liveCosts.get(item.session);
				if (diskCosts !== undefined) return { kind: "readyCosts", costs: diskCosts };
				if (ownHold.kind === "loading") return { kind: "loading" };
				if (ownHold.kind === "unavailable") return { kind: "unavailable" };
				if (ownHold.kind === "failed") return { kind: "failed" };
				return { kind: "loading" };
			}
			if (workspaceSpendHold.kind === "ready") {
				return { kind: "readyCosts", costs: liveCosts.get(item.session) ?? NO_COSTS };
			}
			if (workspaceSpendHold.kind === "loading") return { kind: "loading" };
			if (workspaceSpendHold.kind === "unavailable") return { kind: "unavailable" };
			return { kind: "failed" };
		});

		const archivedState: ArchivedHoldState =
			workspaceSpendHold.kind === "ready"
				? { kind: "ready", archived: workspaceSpendHold.held.data.archived }
				: workspaceSpendHold.kind === "loading"
					? { kind: "loading" }
					: workspaceSpendHold.kind === "unavailable"
						? { kind: "unavailable" }
						: { kind: "failed" };
		return rollupSpend(sessions, states, archivedState);
	}, [sessions, ownHold, workspaceSpendHold]);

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
