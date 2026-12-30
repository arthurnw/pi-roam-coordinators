// The app at home: every coordinated workspace the reader sees, wherever it is, in one list: those with something
// waiting for them first, then the last active. A row says how many threads wait for the reader and how many work, and
// the place it is in where that isn't Pi itself. New makes one right below Pi, for someone who may.
//
// What waits comes from the reader's Inbox, one read for all rows. What works is each workspace's own sessions, held for
// the most recently active rows alone (`COUNTED_COORDINATORS`): work moves a workspace up the list, so further down none
// is going on.

import { Button, ButtonLink, Container, EmptyState } from "@earendil-works/elanor-react";
import type { RolePlaceRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { AddIcon, AddThing, homePath, TitleRow, useLinks, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import styles from "./app.module.css";
import { WorkspaceAvatar } from "./avatars/workspace-avatar.tsx";
import { CoordinatedWorkspace } from "./contract.ts";
import { useCoordinatorList, usePiToMakeIn, useWorkingThreadCount } from "./coordinators.ts";
import { HoldState } from "./hold-state.tsx";
import { messages } from "./messages.ts";
import { StatusMark } from "./status-mark.tsx";
import type { Waiting } from "./waiting.ts";

/** The list (see the file's head). */
export function CoordinatorsHome() {
	const { t } = useMessages(messages);
	const { list, requests, waiting, rows, counted } = useCoordinatorList();
	const pi = usePiToMakeIn();
	const sheet = useSheet();
	if (list.kind !== "ready") return <HoldState hold={list} />;
	return (
		<Container className={styles.page}>
			<div className={styles.home} data-coordinator-home="">
				<TitleRow
					actions={
						pi === undefined ? null : (
							<Button
								data-coordinator-make-new=""
								hierarchy="primary"
								iconStart={<AddIcon />}
								onClick={() => sheet.open(NEW)}
							>
								{t("newCoordinator")}
							</Button>
						)
					}
					level={2}
					name={t("coordinators")}
				/>
				{rows.length === 0 ? (
					<EmptyState.Root>
						<EmptyState.Body>
							<EmptyState.Copy>
								<EmptyState.Title level={3}>{t("none")}</EmptyState.Title>
								<EmptyState.Description>
									{t(pi === undefined ? "noneShared" : "noneText")}
								</EmptyState.Description>
							</EmptyState.Copy>
							{pi === undefined ? (
								<EmptyState.Actions>
									<ButtonLink data-coordinator-to-coding="" href={homePath([], CodingApp)}>
										{t("openCoding")}
									</ButtonLink>
								</EmptyState.Actions>
							) : null}
						</EmptyState.Body>
					</EmptyState.Root>
				) : (
					<div className={styles.group}>
						{rows.map((row) => (
							<PlaceRow
								counted={counted.has(row.workspace)}
								key={row.workspace}
								requests={requests}
								row={row}
								waiting={waiting.get(row.workspace) ?? 0}
							/>
						))}
					</div>
				)}
			</div>
			{sheet.isOpen(NEW) && pi !== undefined ? (
				<AddThing
					onAdded={sheet.close}
					onClose={sheet.close}
					opens
					start={{ kind: CoordinatedWorkspace.name }}
					workspace={pi}
				/>
			) : null}
		</Container>
	);
}

const NEW = "new";

/** One coordinated workspace. */
function PlaceRow({
	row,
	waiting,
	requests,
	counted,
}: {
	readonly row: RolePlaceRow;
	readonly waiting: number;
	readonly requests: Waiting;
	readonly counted: boolean;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	// The path from Pi down to it: Pi itself is no place worth naming.
	const place = row.path.length > 2 ? row.path.at(-2)?.name : undefined;
	return (
		<a
			className={styles.row}
			data-coordinator-place={row.workspace}
			href={links.href({ kind: "workspace", workspace: row.workspace })}
		>
			<span className={styles.homeAvatar} data-coordinator-row-avatar="">
				<WorkspaceAvatar
					className={styles.homeAvatarGraphic}
					name={row.name}
					requests={requests}
					size={28}
					state={counted || waiting > 0 ? undefined : "idle"}
					workspace={row.workspace}
				/>
			</span>
			<span className={styles.words}>
				<span className={styles.name}>{row.name}</span>
				<span className={styles.line}>
					{place === undefined ? null : <span>{place}</span>}
					{waiting === 0 ? null : (
						<span className={styles.waits} data-coordinator-waits={waiting}>
							{t("waitCount", waiting)}
						</span>
					)}
					{counted ? <Working workspace={row.workspace} /> : null}
				</span>
			</span>
			{row.activity === undefined ? null : <TimeAgo at={row.activity.touchedAt} className={styles.time} />}
		</a>
	);
}

/** How many of a workspace's threads work now; nothing while none does. */
function Working({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const working = useWorkingThreadCount(workspace);
	return working === 0 ? null : (
		<span className={styles.works} data-coordinator-works={working}>
			<StatusMark reason={undefined} status="working" /> {t("workCount", working)}
		</span>
	);
}
