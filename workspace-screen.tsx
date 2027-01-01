// A coordinated workspace for someone in it: its title row (name, goal, Share, Set up), the chat with its coordinator
// and, beside it on a desktop, the panel (`panel.tsx`): Threads and Context, a thread, a new one's start, or what else
// the address names. On a phone Chat, Threads and Context are three tabs, and what one opens fills the screen. The
// Settings face of the workspace or of a thing in it shows in the app too, under its way back.

import { Button, IconButton, Tabs } from "@earendil-works/elanor-react";
import type { SessionId, ThingId, ViewId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionView } from "@earendil-works/pi-roam/v1/transcript";
import {
	Apps,
	ArrowBackIcon,
	HostedView,
	homePath,
	ManageDialog,
	NotAvailable,
	type OnPiece,
	PersonAddIcon,
	Settings,
	SettingsIcon,
	type SidePartToken,
	type Target,
	TitleRow,
	useLinks,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useRegistry,
	useSheet,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	SessionCommands,
	SessionParts,
	type SessionSide,
	SessionSideProvider,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import styles from "./app.module.css";
import type { AvatarState } from "./avatars/state.ts";
import { WorkspaceAvatar } from "./avatars/workspace-avatar.tsx";
import { CoordinatorApp, type CoordinatorId, CoordinatorKind } from "./contract.ts";
import { CoordinatorSidePane, type OpenSidePart, type SidePart } from "./coordinator-side.tsx";
import { coordinatorIdOf } from "./coordinators.ts";
import { CornerAvatar, useMarkCoordinatorScreen } from "./corner-avatar.tsx";
import { FILES_PART, useFilesPart } from "./files-tab.tsx";
import "./hide-acks.css";
import { useHideCoordinatorAcks } from "./hide-acks.ts";
import { HoldState } from "./hold-state.tsx";
import { type ArrivalStatus, lastViewStore, stepLastView } from "./last-view.ts";
import { messages } from "./messages.ts";
import { COORDINATOR_READ, type CoordinatorHeld, Panel, PanelTabs, type TabName } from "./panel.tsx";
import { type AppRoute, appRoute, CHAT, type Focus, type Route, type Shown, shownAt } from "./route.ts";
import { useScratchpadPart } from "./scratchpad-tab.tsx";
import { CoordinatorSpend } from "./spend.tsx";
import { avatarStateOf, type ThreadsHeld, useThreads } from "./threads-held.ts";

/** What the screen takes: the workspace, what its address names (`focus`, `target`) and the app's piece. */
export type WorkspaceScreenProps = {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly focus: Focus;
	readonly target: Target | null;
	readonly route: Route;
};

/** The screen (see the file's head). */
export function WorkspaceScreen(props: WorkspaceScreenProps) {
	const { workspace, route, target } = props;
	const things = useThings(workspace, OWN);
	const coordinator = things.kind === "ready" ? coordinatorIdOf(things.rows) : undefined;
	const hold = useThing(CoordinatorKind, workspace, coordinator, COORDINATOR_READ);
	if (route.value.kind === "settings")
		return (
			<SettingsScreen name={props.name} target={target ?? { kind: "workspace", workspace }} workspace={workspace} />
		);
	if (things.kind !== "ready") return <HoldState hold={things} />;
	if (coordinator === undefined) return null;
	if (hold.kind !== "ready") return <HoldState hold={hold} />;
	return <Ready {...props} coordinator={coordinator} held={hold.held} />;
}

/** Its own: a coordinated workspace may stand in another, whose Coordinator comes down to it. */
const OWN = { kind: CoordinatorKind, from: "here" } as const;

/** The screen once its Coordinator is held. */
function Ready({
	workspace,
	name,
	focus,
	route,
	held,
	coordinator,
}: WorkspaceScreenProps & { readonly held: CoordinatorHeld; readonly coordinator: CoordinatorId }) {
	const narrow = useNarrowViewport();
	const hasScratchpad = useScratchpadPart() !== undefined;
	const hasFiles = useFilesPart() !== undefined;
	useMarkCoordinatorScreen();
	const own = held.data.session;
	const shown = useMemo(() => shownAt(route.value, focus, own), [route.value, focus, own]);
	const threads = useThreads(workspace, held);
	const links = useLinks();
	const area = useId();
	const parts = useRegistry(SessionParts);
	const isBareDefault = focus.kind === "here" && route.value.kind === "chat" && route.inner.length === 0;
	const arrivalRef = useRef<{ readonly workspace: WorkspaceId; readonly status: ArrivalStatus }>({
		workspace,
		status: "pending",
	});
	if (arrivalRef.current.workspace !== workspace) {
		arrivalRef.current = { workspace, status: "pending" };
	}
	const partsReady = parts !== undefined;
	const threadsReady = threads.kind !== "loading";
	useEffect(() => {
		const step = stepLastView({
			status: arrivalRef.current.status,
			workspace,
			isBareDefault,
			shown,
			availability: {
				partsReady,
				hasScratchpad,
				hasFiles,
				threadsReady,
				hasThread: (session) => hasActiveThread(threads, session),
			},
			store: lastViewStore,
		});
		arrivalRef.current = { workspace, status: step.nextStatus };
		if (step.navigate === undefined) return;
		if (step.navigate.kind === "tab") {
			route.replace(step.navigate.route);
		} else {
			links.replace({ kind: "workspace", workspace: step.navigate.session });
		}
	}, [workspace, isBareDefault, shown, partsReady, hasScratchpad, hasFiles, threadsReady, threads, route, links]);
	const [openSide, setOpenSide] = useState<OpenSidePart | null>(null);
	const filesScope = `${workspace}/${own ?? ""}`;
	const [filesState, setFilesState] = useState<{ readonly scope: string; readonly piece: readonly string[] }>({
		scope: filesScope,
		piece: NO_PIECE,
	});
	const filesPiece = filesState.scope === filesScope ? filesState.piece : NO_PIECE;
	const onFilesPiece = useCallback<OnPiece>((piece) => setFilesState({ scope: filesScope, piece }), [filesScope]);
	const resetKey = `${workspace}/${own ?? ""}/${shownKeyOf(shown)}`;
	const [lastResetKey, setLastResetKey] = useState(resetKey);
	if (lastResetKey !== resetKey) {
		setLastResetKey(resetKey);
		if (openSide !== null) setOpenSide(null);
	}
	const side = useMemo<SessionSide>(
		() => ({
			area,
			open: (target: SidePartToken<unknown> | ThingId, value?: unknown) => {
				if (typeof target === "string") {
					setOpenSide(null);
					links.open({ kind: "thing", workspace: own ?? workspace, thing: target });
					return;
				}
				const entry = parts?.find(
					(candidate): candidate is SidePart => candidate.slot === "side" && candidate.part === target.part,
				);
				if (entry === undefined) return;
				if (entry.part === FILES_PART) {
					setFilesState({ scope: filesScope, piece: value === undefined ? NO_PIECE : entry.pieceOf(value) });
					setOpenSide(null);
					links.open({ kind: "workspace", workspace }, { kind: "piece", piece: appRoute.format(FILES) });
					return;
				}
				setOpenSide({ part: entry.part, piece: value === undefined ? NO_PIECE : entry.pieceOf(value) });
			},
		}),
		[area, filesScope, links, own, parts, workspace],
	);
	const sideEntry =
		openSide === null
			? undefined
			: parts?.find(
					(candidate): candidate is SidePart => candidate.slot === "side" && candidate.part === openSide.part,
				);
	const bookmarksPart = useMemo(
		() =>
			parts?.find(
				(candidate): candidate is SidePart => candidate.slot === "side" && candidate.part === BOOKMARKS_PART,
			),
		[parts],
	);
	const onToggleBookmarks = useCallback(() => {
		setOpenSide((current) => (current?.part === BOOKMARKS_PART ? null : { part: BOOKMARKS_PART, piece: NO_PIECE }));
	}, []);
	const sidePane =
		openSide !== null && own !== null && sideEntry !== undefined ? (
			<CoordinatorSidePane
				entry={sideEntry}
				key={sideEntry.part}
				onClose={() => setOpenSide(null)}
				onPiece={(piece) => setOpenSide((current) => (current === null ? null : { ...current, piece }))}
				piece={openSide.piece}
				session={own}
			/>
		) : null;
	const settings =
		held.can.configure === undefined
			? undefined
			: links.href({ kind: "thing", workspace, thing: coordinator }, { kind: "settings" });
	// Nothing said yet, by anyone: what this place is for.
	const fresh = threads.kind === "ready" && threads.fresh;
	const waiting = threads.kind === "ready" ? threads.groups.get("waiting")!.length : 0;
	const avatarState = avatarStateOf(threads);
	const title = (
		<Title
			avatarState={avatarState}
			bookmarksOpen={openSide?.part === BOOKMARKS_PART}
			bookmarksPart={own === null ? undefined : bookmarksPart}
			goal={held.data.goal ?? ""}
			name={name}
			onToggleBookmarks={own === null ? undefined : onToggleBookmarks}
			own={own}
			settings={settings}
			threads={threads}
			workspace={workspace}
		/>
	);
	const sessionCommands = own === null ? null : <CoordinatorSessionCommands session={own} />;
	const panel = (
		<Panel
			filesPiece={filesPiece}
			held={held}
			onFilesPiece={onFilesPiece}
			route={route}
			shown={shown}
			threads={threads}
			workspace={workspace}
		/>
	);
	const chat = <Chat held={held} route={route} />;
	const phoneTabs = useMemo<readonly TabName[]>(
		() => [
			"chat",
			"threads",
			"context",
			...(hasScratchpad ? (["scratchpad"] as const) : []),
			...(hasFiles ? (["files"] as const) : []),
		],
		[hasScratchpad, hasFiles],
	);
	if (!narrow)
		return (
			<SessionSideProvider value={side}>
				{sessionCommands}
				<div className={styles.screen} data-coordinator-screen={workspace}>
					{title}
					<div className={styles.columns}>
						<div className={styles.main}>
							<div className={styles.chat}>
								{fresh ? <FirstWords /> : null}
								{chat}
							</div>
						</div>
						<div className={styles.side}>{sidePane ?? panel}</div>
					</div>
					<CornerAvatar coordinator={coordinator} name={name} session={own} state={avatarState} />
				</div>
			</SessionSideProvider>
		);
	if (sidePane !== null)
		return (
			<SessionSideProvider value={side}>
				{sessionCommands}
				<div className={styles.screen} data-coordinator-screen={workspace}>
					{sidePane}
				</div>
			</SessionSideProvider>
		);
	if (!isTab(shown))
		return (
			<SessionSideProvider value={side}>
				{sessionCommands}
				<div className={styles.screen} data-coordinator-screen={workspace}>
					{panel}
					{shown.kind === "thread" ? (
						<CornerAvatar coordinator={coordinator} name={name} session={shown.session} state={avatarState} />
					) : null}
				</div>
			</SessionSideProvider>
		);
	const phoneTab =
		(shown.kind === "scratchpad" && !hasScratchpad) || (shown.kind === "files" && !hasFiles) ? "threads" : shown.kind;
	return (
		<SessionSideProvider value={side}>
			{sessionCommands}
			<div className={styles.screen} data-coordinator-screen={workspace}>
				{title}
				<Tabs.Root className={styles.phone} value={phoneTab}>
					<PanelTabs tabs={phoneTabs} waiting={waiting} workspace={workspace} />
					{/* One panel, its content the tab's: a panel per tab lingers a frame beside the next, which jumps. */}
					<Tabs.Panel
						className={
							phoneTab === "chat"
								? styles.chat
								: phoneTab === "scratchpad"
									? styles.scratchpadBody
									: phoneTab === "files"
										? styles.filesBody
										: styles.body
						}
						value={phoneTab}
					>
						{phoneTab === "chat" && fresh ? <FirstWords /> : null}
						{phoneTab === "chat" ? chat : panel}
					</Tabs.Panel>
				</Tabs.Root>
				{phoneTab === "chat" ? (
					<CornerAvatar coordinator={coordinator} name={name} session={own} state={avatarState} />
				) : null}
			</div>
		</SessionSideProvider>
	);
}

/** Whether `session` is currently an active (non-archived) child thread in `threads`. */
function hasActiveThread(threads: ThreadsHeld, session: SessionId): boolean {
	if (threads.kind !== "ready") return false;
	for (const group of threads.groups.values()) {
		if (group.some((thread) => thread.session === session)) return true;
	}
	return false;
}

/** Stable key of `shown`, used to close an opened coordinator side pane when the user navigates elsewhere. */
function shownKeyOf(shown: Shown): string {
	switch (shown.kind) {
		case "thread":
			return `thread:${shown.session}`;
		case "target":
			return shown.target.kind === "thing"
				? `thing:${shown.target.workspace}/${shown.target.thing}`
				: `workspace:${shown.target.workspace}`;
		default:
			return shown.kind;
	}
}

const FILES: AppRoute = { kind: "files" };

/** Whether `shown` is one of a phone's tabs; anything else fills the screen. */
function isTab(shown: Shown): shown is { readonly kind: TabName } {
	return (
		shown.kind === "chat" ||
		shown.kind === "threads" ||
		shown.kind === "context" ||
		shown.kind === "scratchpad" ||
		shown.kind === "files"
	);
}

/** The chat with the coordinator: its session's own view, without a session's header and side views. */
function Chat({ held, route }: { readonly held: CoordinatorHeld; readonly route: Route }) {
	const { t } = useMessages(messages);
	const { session } = held.data;
	const chat = route.value.kind === "chat";
	const hostRef = useRef<HTMLDivElement>(null);
	useHideCoordinatorAcks(hostRef, session);
	if (session === null) return <p className={styles.quiet}>{t("preparing")}</p>;
	return (
		<div className="coord-chat-host" data-coordinator-chat="" ref={hostRef}>
			<HostedView
				onPiece={(piece, how) => {
					// Its view keeps no piece of its own; one it moved to is the chat's, never the panel's.
					if (chat && how === "push") route.go(CHAT, piece);
				}}
				piece={chat ? route.inner : NO_PIECE}
				target={{ kind: "workspace", workspace: session }}
				view={SessionView}
			/>
		</div>
	);
}

const NO_PIECE: readonly string[] = [];

/** What someone new here reads above the empty chat. */
function FirstWords() {
	const { t } = useMessages(messages);
	return (
		<p className={styles.first} data-coordinator-first="">
			{t("firstWords")}
		</p>
	);
}

/** The title row: the name, the goal, total spend, Share and Set up. */
function Title({
	workspace,
	name,
	goal,
	settings,
	own,
	threads,
	avatarState,
	bookmarksPart,
	bookmarksOpen,
	onToggleBookmarks,
}: {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly goal: string;
	/** The Coordinator's Settings (its goal, its limit), for someone who may change them. */
	readonly settings: string | undefined;
	readonly own: SessionId | null;
	readonly threads: ThreadsHeld;
	readonly avatarState: AvatarState;
	readonly bookmarksPart: SidePart | undefined;
	readonly bookmarksOpen: boolean;
	readonly onToggleBookmarks: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const sheet = useSheet();
	const setUp = useSetUp(workspace);
	const BookmarksIcon = bookmarksPart?.icon;
	return (
		<div className={styles.title}>
			<TitleRow
				actions={
					<div className={styles.titleActions}>
						<CoordinatorSpend own={own} threads={threads} workspace={workspace} />
						{bookmarksPart !== undefined && BookmarksIcon !== undefined && onToggleBookmarks !== undefined ? (
							<IconButton
								aria-label={text(bookmarksPart.title)}
								aria-pressed={bookmarksOpen}
								data-coordinator-bookmarks=""
								hierarchy="tertiary"
								onClick={onToggleBookmarks}
							>
								<BookmarksIcon />
							</IconButton>
						) : null}
						<IconButton
							aria-label={t("share")}
							data-coordinator-share=""
							hierarchy="tertiary"
							onClick={() => sheet.open(SHARE)}
						>
							<PersonAddIcon />
						</IconButton>
						<IconButton aria-label={t("setUp")} data-coordinator-set-up="" hierarchy="tertiary" onClick={setUp}>
							<SettingsIcon />
						</IconButton>
					</div>
				}
				data={{ "data-coordinator-title": "" }}
				level={2}
				line={
					settings !== undefined ? (
						<a className={styles.goal} data-coordinator-goal-link="" href={settings}>
							{goal === "" ? t("goalAdd") : goal}
						</a>
					) : goal === "" ? undefined : (
						<span className={styles.goal}>{goal}</span>
					)
				}
				mark={
					<a
						aria-label={t("all")}
						className={styles.all}
						data-coordinator-all=""
						href={homePath([], CoordinatorApp)}
						title={t("all")}
					>
						<WorkspaceAvatar
							className={styles.titleAvatar}
							name={name}
							size={24}
							state={avatarState}
							workspace={workspace}
						/>
					</a>
				}
				name={name}
			/>
			{sheet.isOpen(SHARE) ? <ManageDialog onClose={sheet.close} workspace={workspace} /> : null}
		</div>
	);
}

const SHARE = "share";
const BOOKMARKS_PART = "anw.bookmarks.bookmarks";

/** Mounts the coordinator session's side-part commands (e.g. Show saved bookmarks) inside `SessionSideProvider`. */
function CoordinatorSessionCommands({ session }: { readonly session: SessionId }) {
	const main = useMainConversation(session);
	if (main.kind !== "ready") return null;
	return <SessionCommands conversation={main.main} session={session} />;
}

/** The Map plugin's app, by its id: where it is installed, a place's things are arranged there. */
const MAP_APP = "badlogic.map.app" as ViewId;

/** Opens where `workspace` is set up: on the Map where that app is installed, else its Settings. */
function useSetUp(workspace: WorkspaceId): () => void {
	const links = useLinks();
	const map = useRegistry(Apps)?.byId.has(MAP_APP) === true;
	return useCallback(() => {
		links.open({ kind: "workspace", workspace }, map ? { kind: "app", app: MAP_APP } : { kind: "settings" });
	}, [links, workspace, map]);
}

/** The Settings face of `target`, under its way back to the workspace, named by it. */
function SettingsScreen({
	workspace,
	name,
	target,
}: {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly target: Target;
}) {
	const links = useLinks();
	if (target.kind !== "workspace" && target.kind !== "thing") return <NotAvailable />;
	const back = () => links.replace({ kind: "workspace", workspace }, { kind: "piece", piece: appRoute.format(CHAT) });
	return (
		<div className={styles.screen} data-coordinator-settings-screen="">
			<div className={styles.bar}>
				<Button data-coordinator-back="" hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={back}>
					{name}
				</Button>
			</div>
			<div className={styles.settings}>
				<Settings target={target} />
			</div>
		</div>
	);
}
