// The overview: the threads by what they need from the reader, each group under its name and count, the resolved ones
// folded. A row is a link to its thread: its status, its name, where it stands in a sentence, a lock for a Private one
// and when it was last active. What a thread asks the reader shows under its row, answered there without opening it.
//
// Supports 1-click group quick actions (Resolve all, Mark all read) and a zero-jump bulk-select mode:
// a quiet Select button sits on the first visible group heading (zero wasted vertical space), checkboxes swap directly
// into the existing leading status-mark column, and all Select controls + actions dock at the bottom.

import { Button, Checkbox, Collapsible, EmptyState, IconButton } from "@earendil-works/elanor-react";
import { MyMarks, type RequestView, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ArchiveIcon,
	CheckIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	LockIcon,
	RequestCard,
	RestartAltIcon,
	TaskAltIcon,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { reasonOf, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type MouseEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./app.module.css";
import {
	allThreadsOf,
	archiveThreads,
	canQuickResolveGroup,
	isUnreadThread,
	markThreadsRead,
	type ReadMarks,
	type Resolve,
	resolveThreads,
	summarizeSelection,
	toggleGroupSelection,
	visibleThreadsOf,
} from "./bulk-actions.ts";
import { GROUPS, type Group, type Thread } from "./groups.ts";
import { HoldState } from "./hold-state.tsx";
import { messages } from "./messages.ts";
import { ClosedThread, ResolvedOpen } from "./slots.ts";
import { StatusMark } from "./status-mark.tsx";
import type { ThreadsHeld } from "./threads-held.ts";

export type { Resolve };

/** The marks hold reads nothing: `set` is all a mark write calls. */
const NO_READ = [] as const;
const EMPTY_SELECTION: ReadonlySet<SessionId> = new Set();

/** The overview of `workspace`'s `threads` (see the file's head). */
export function Overview({
	threads,
	workspace,
	resolve,
}: {
	readonly threads: ThreadsHeld;
	readonly workspace: WorkspaceId;
	/** What a reader who may resolve does it with. */
	readonly resolve: Resolve | undefined;
}) {
	const { t } = useMessages(messages);
	const [selecting, setSelecting] = useState(false);
	const [resolvedOpen] = usePageSlot(ResolvedOpen, workspace);
	const [selected, setSelected] = useState<ReadonlySet<SessionId>>(EMPTY_SELECTION);
	const [confirmArchive, setConfirmArchive] = useState(false);
	const marksHold = useHeld(MyMarks, {}, NO_READ);
	const marks: ReadMarks | undefined = marksHold.kind === "ready" ? marksHold.held.plain : undefined;
	const bulkAction = useAction();

	const exitSelect = useCallback(() => {
		setSelecting(false);
		setSelected(EMPTY_SELECTION);
		setConfirmArchive(false);
	}, []);

	// Reset local selection when switching workspaces or when the thread list empties.
	const prevWorkspace = useRef(workspace);
	useEffect(() => {
		if (prevWorkspace.current !== workspace) {
			prevWorkspace.current = workspace;
			exitSelect();
		}
	}, [workspace, exitSelect]);

	useEffect(() => {
		if (selecting && threads.kind === "ready" && threads.count === 0) exitSelect();
	}, [selecting, threads, exitSelect]);

	// Escape first cancels archive confirmation, then exits Select mode.
	useEffect(() => {
		if (!selecting) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			if (confirmArchive) setConfirmArchive(false);
			else exitSelect();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [selecting, confirmArchive, exitSelect]);

	const allThreads = useMemo(() => (threads.kind === "ready" ? allThreadsOf(threads.groups) : []), [threads]);
	const visibleThreads = useMemo(
		() => (threads.kind === "ready" ? visibleThreadsOf(threads.groups, resolvedOpen) : []),
		[threads, resolvedOpen],
	);
	const summary = useMemo(() => summarizeSelection(allThreads, selected), [allThreads, selected]);
	const allVisibleSelected =
		visibleThreads.length > 0 && visibleThreads.every((thread) => selected.has(thread.session));

	const toggleRow = useCallback((session: SessionId) => {
		setConfirmArchive(false);
		setSelected((prev) => {
			const next = new Set(prev);
			if (next.has(session)) next.delete(session);
			else next.add(session);
			return next;
		});
	}, []);

	const toggleGroup = useCallback((rows: readonly Thread[]) => {
		setConfirmArchive(false);
		setSelected((prev) => toggleGroupSelection(prev, rows));
	}, []);

	const selectAllVisible = useCallback(() => {
		setConfirmArchive(false);
		setSelected(new Set(visibleThreads.map((thread) => thread.session)));
	}, [visibleThreads]);

	const clearSelection = useCallback(() => {
		setConfirmArchive(false);
		setSelected(EMPTY_SELECTION);
	}, []);

	if (threads.kind !== "ready") return <HoldState hold={threads} />;
	if (threads.count === 0)
		return (
			<div className={styles.empty} data-coordinator-no-threads="">
				<EmptyState.Root>
					<EmptyState.Body>
						<EmptyState.Copy>
							<EmptyState.Title level={3}>{t("noThreads")}</EmptyState.Title>
							<EmptyState.Description>{t("noThreadsText")}</EmptyState.Description>
						</EmptyState.Copy>
					</EmptyState.Body>
				</EmptyState.Root>
			</div>
		);

	const move = threads.move;
	const runBulk = (
		work: (ctx: Parameters<Parameters<typeof bulkAction.run>[0]>[0]) => Promise<void>,
		exit = false,
	) => {
		void bulkAction.run(async (ctx) => {
			await work(ctx);
			if (exit) exitSelect();
		});
	};

	const runResolveSelected = () => {
		if (resolve === undefined || summary.resolvable.length === 0) return;
		const sessions = summary.resolvable.map((thread) => thread.session);
		runBulk((ctx) => resolveThreads(resolve, sessions, true, ctx), true);
	};

	const runReopenSelected = () => {
		if (resolve === undefined || summary.reopenable.length === 0) return;
		const sessions = summary.reopenable.map((thread) => thread.session);
		runBulk((ctx) => resolveThreads(resolve, sessions, false, ctx), true);
	};

	const runMarkReadSelected = () => {
		if (marks === undefined || summary.readable.length === 0) return;
		const readable = summary.readable;
		runBulk((ctx) => markThreadsRead(marks, readable, ctx), true);
	};

	const runArchiveSelected = () => {
		if (move === undefined || summary.selected.length === 0) return;
		const sessions = summary.selected.map((thread) => thread.session);
		runBulk((ctx) => archiveThreads(move, sessions, ctx), true);
	};

	const nonEmptyGroups = GROUPS.filter((group) => threads.groups.get(group)!.length > 0);
	const firstGroup = nonEmptyGroups[0];

	return (
		<div className={styles.overviewWrap} data-coordinator-overview="">
			{bulkAction.error ? (
				<div className={styles.bulkError}>
					<ErrorLine text={bulkAction.error} />
				</div>
			) : null}
			<div className={styles.groups}>
				{nonEmptyGroups.map((group) => {
					const rows = threads.groups.get(group)!;
					const isFirst = group === firstGroup;
					const unreadRows = rows.filter(isUnreadThread);
					const allGroupSelected = selecting && rows.every((row) => selected.has(row.session));
					const showQuickResolve =
						!selecting && resolve !== undefined && canQuickResolveGroup(group) && rows.length >= 2;
					const showQuickMarkRead =
						!selecting &&
						marks !== undefined &&
						((group === "resolved" && unreadRows.length > 0) || (group === "unread" && unreadRows.length >= 2));
					const showSelectTrigger = !selecting && isFirst;

					const headingActions = selecting ? (
						<div className={styles.headingActs} key="select-acts">
							<Button
								aria-label={t("selectGroup", t(group))}
								className={styles.headingAct}
								data-coordinator-group-select={group}
								density="compact"
								disabled={bulkAction.pending}
								hierarchy="tertiary"
								onClick={() => toggleGroup(rows)}
							>
								{allGroupSelected ? t("deselect") : t("selectAll")}
							</Button>
						</div>
					) : showQuickResolve || showQuickMarkRead || showSelectTrigger ? (
						<div className={styles.headingActs} key="quick-acts">
							{showQuickMarkRead && marks !== undefined ? (
								<Button
									className={styles.headingAct}
									data-coordinator-group-mark-read={group}
									density="compact"
									disabled={bulkAction.pending}
									hierarchy="tertiary"
									onClick={() => runBulk((ctx) => markThreadsRead(marks, unreadRows, ctx))}
								>
									{t("markAllRead")}
								</Button>
							) : null}
							{showQuickResolve && resolve !== undefined ? (
								<Button
									className={styles.headingAct}
									data-coordinator-group-resolve={group}
									density="compact"
									disabled={bulkAction.pending}
									hierarchy="tertiary"
									onClick={() =>
										runBulk((ctx) =>
											resolveThreads(
												resolve,
												rows.map((thread) => thread.session),
												true,
												ctx,
											),
										)
									}
								>
									{t("resolveAll")}
								</Button>
							) : null}
							{showSelectTrigger ? (
								<Button
									className={styles.headingAct}
									data-coordinator-select=""
									density="compact"
									disabled={bulkAction.pending}
									hierarchy="tertiary"
									onClick={() => setSelecting(true)}
								>
									{t("select")}
								</Button>
							) : null}
						</div>
					) : null;

					const list = rows.map((thread) => (
						<Row
							key={thread.session}
							onToggle={toggleRow}
							resolve={resolve}
							selected={selected.has(thread.session)}
							selecting={selecting}
							thread={thread}
							workspace={workspace}
						/>
					));

					return group === "resolved" ? (
						<Folded
							actions={headingActions}
							count={rows.length}
							group={group}
							key={group}
							unread={unreadRows.length > 0}
							workspace={workspace}
						>
							{list}
						</Folded>
					) : (
						<section className={styles.group} data-coordinator-group={group} key={group}>
							<div className={styles.headingRow}>
								<h3 className={styles.heading}>
									{t(group)} <span className={styles.count}>{rows.length}</span>
								</h3>
								{headingActions}
							</div>
							{list}
						</section>
					);
				})}
			</div>
			{selecting ? (
				<BulkDock
					allVisibleSelected={allVisibleSelected}
					canArchive={move !== undefined}
					canMarkRead={marks !== undefined}
					canResolve={resolve !== undefined}
					confirmArchive={confirmArchive}
					onArchiveClick={() => setConfirmArchive(true)}
					onArchiveConfirm={runArchiveSelected}
					onCancelArchive={() => setConfirmArchive(false)}
					onClear={clearSelection}
					onDone={exitSelect}
					onMarkRead={runMarkReadSelected}
					onReopen={runReopenSelected}
					onResolve={runResolveSelected}
					onSelectAll={selectAllVisible}
					pending={bulkAction.pending}
					readableCount={summary.readable.length}
					reopenableCount={summary.reopenable.length}
					resolvableCount={summary.resolvable.length}
					selectedCount={summary.selected.length}
				/>
			) : null}
		</div>
	);
}

/** Bottom-docked selection bar shown while in Select mode so the thread list above never shifts. */
function BulkDock({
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
}: {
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
}) {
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

/** A group folded until the reader opens it; how they left it stays, per workspace. */
function Folded({
	group,
	count,
	unread,
	workspace,
	actions,
	children,
}: {
	readonly group: Group;
	readonly count: number;
	/** Whether one of them has an answer the reader hasn't seen: said on the fold. */
	readonly unread: boolean;
	readonly workspace: WorkspaceId;
	readonly actions: ReactNode;
	readonly children: readonly ReactNode[];
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = usePageSlot(ResolvedOpen, workspace);
	return (
		<Collapsible.Root
			className={styles.group}
			data-coordinator-group={group}
			onOpenChange={(next: boolean) => setOpen(next)}
			open={open}
			render={<section />}
		>
			<div className={styles.headingRow}>
				<h3 className={styles.heading}>
					<Collapsible.Trigger className={styles.fold} data-coordinator-fold="">
						{t(group)} <span className={styles.count}>{count}</span>
						{unread && !open ? <StatusMark reason={undefined} status="unread" /> : null}
						{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					</Collapsible.Trigger>
				</h3>
				{actions}
			</div>
			<Collapsible.Panel>{children}</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/** A thread's row, and what it asks the reader. */
function Row({
	thread,
	workspace,
	resolve,
	selecting,
	selected,
	onToggle,
}: {
	readonly thread: Thread<RequestView>;
	readonly workspace: WorkspaceId;
	readonly resolve: Resolve | undefined;
	readonly selecting: boolean;
	readonly selected: boolean;
	readonly onToggle: (session: SessionId) => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const link = useRef<HTMLAnchorElement>(null);
	// Back from this thread by its Close: the focus returns to where it was opened.
	const [closed, setClosed] = usePageSlot(ClosedThread, workspace);
	useEffect(() => {
		if (closed !== thread.session) return;
		link.current?.focus();
		setClosed(undefined);
	}, [closed, thread.session, setClosed]);
	// A person's Stop: its mark says nothing of it. The summary is an open map, so its run is compared as a value.
	const stopped = thread.status.summary?.run === "stopped";
	// A question someone else is to answer: the reader's own stands under the row.
	const state = thread.asking && thread.requests.length === 0 ? "waitsForAnswer" : stopped ? "stopped" : undefined;

	const wordsAndTime = (
		<>
			<span className={styles.words}>
				<span className={styles.nameLine}>
					<span className={styles.name}>{thread.name}</span>
					{thread.private ? (
						<span aria-label={t("privateThread")} className={styles.lock} role="img" title={t("privateThread")}>
							<LockIcon />
						</span>
					) : null}
				</span>
				{state !== undefined || thread.line !== "" ? (
					<span className={styles.line}>
						{state === undefined ? null : <span data-coordinator-state={state}>{t(state)}</span>}
						{thread.line === "" ? null : <span>{thread.line}</span>}
					</span>
				) : null}
			</span>
			<TimeAgo at={thread.touchedAt} className={styles.time} />
		</>
	);

	const onSelectRowClick = (event: MouseEvent<HTMLDivElement>) => {
		if ((event.target as HTMLElement).closest('[role="checkbox"]')) return;
		onToggle(thread.session);
	};

	return (
		<div className={styles.thread} data-coordinator-thread-row={thread.session}>
			{selecting ? (
				// biome-ignore lint/a11y/noStaticElementInteractions: Checkbox.Root inside provides keyboard semantics; row click is a pointer convenience.
				// biome-ignore lint/a11y/useKeyWithClickEvents: Checkbox.Root inside handles keyboard toggling.
				<div
					className={styles.row}
					data-selected={selected ? "" : undefined}
					data-selecting=""
					data-unread={thread.mark === "unread" ? "" : undefined}
					onClick={onSelectRowClick}
				>
					<span className={styles.mark}>
						<Checkbox.Root
							aria-label={t("selectThread", thread.name)}
							checked={selected}
							data-coordinator-row-check={thread.session}
							onCheckedChange={() => onToggle(thread.session)}
						>
							<Checkbox.Indicator />
						</Checkbox.Root>
					</span>
					{wordsAndTime}
				</div>
			) : (
				<a
					className={styles.row}
					data-unread={thread.mark === "unread" ? "" : undefined}
					href={links.href({ kind: "workspace", workspace: thread.session })}
					ref={link}
				>
					<span className={styles.mark}>
						<StatusMark reason={reasonOf(thread.status)} status={thread.mark} />
					</span>
					{wordsAndTime}
				</a>
			)}
			{selecting || resolve === undefined ? null : <ResolveInRow resolve={resolve} thread={thread} />}
			{thread.requests.map((request) => (
				<Asked key={request.request} request={request} />
			))}
		</div>
	);
}

/** Resolve or Reopen at a row's end, for a pointer or the keyboard; on a touch screen the thread itself has it. */
function ResolveInRow({ thread, resolve }: { readonly thread: Thread; readonly resolve: Resolve }) {
	const { t } = useMessages(messages);
	const action = useAction(resolve);
	const { session, resolved } = thread;
	return (
		<IconButton
			aria-label={`${t(resolved ? "reopen" : "resolve")}: ${thread.name}`}
			className={styles.rowAct}
			data-coordinator-row-resolve={session}
			density="compact"
			hierarchy="tertiary"
			onClick={() => action.run((ctx) => resolve.setResolved({ thread: session, resolved: !resolved }, ctx))}
			disabled={action.pending}
			title={action.error ?? t(resolved ? "reopen" : "resolve")}
		>
			{resolved ? <RestartAltIcon /> : <TaskAltIcon />}
		</IconButton>
	);
}

/** One request, its form in the row; one with no place in the thread's transcript yet is answered in the thread. */
function Asked({ request }: { readonly request: RequestView }) {
	const from = request.conversation;
	if (from?.entry === undefined) return <p className={styles.asked}>{request.description}</p>;
	return (
		<div className={styles.card} data-coordinator-request={request.request}>
			<RequestCard
				at={{ session: from.session, conversation: from.key, entry: from.entry }}
				request={request.request}
			/>
		</div>
	);
}
