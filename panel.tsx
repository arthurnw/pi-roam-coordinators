// The panel beside the chat (on a phone the screen under its tabs): the threads (`overview.tsx`) and what was made
// (`context.tsx`) as two tabs, and what they open in their place: a thread with its session's own header, and, each
// under a bar with its way back, a new thread's start, a document, a widget or whatever else the address names.

import { Button, IconButton, Tabs } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	ArrowBackIcon,
	ErrorLine,
	HostedView,
	type OnPiece,
	type Target,
	useAction,
	useLinks,
	useLocate,
	useMessages,
	useNarrowViewport,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { SessionFrame, StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./app.module.css";
import { ContextTab } from "./context.tsx";
import { FilesTab, useFilesPart } from "./files-tab.tsx";
import { lastViewStore } from "./last-view.ts";
import { useMayMakeIn } from "./makes.ts";
import { messages } from "./messages.ts";
import { Overview } from "./overview.tsx";
import { type AppRoute, appRoute, CHAT, type Route, type Shown } from "./route.ts";
import { ScratchpadTab, useScratchpadPart } from "./scratchpad-tab.tsx";
import { ClosedThread } from "./slots.ts";
import { type ThreadActs, ThreadHead } from "./thread-head.tsx";
import { COORDINATOR_READ, type CoordinatorHeld, type ThreadsHeld } from "./threads-held.ts";

export { COORDINATOR_READ, type CoordinatorHeld };

/** What the panel takes. */
export type PanelProps = {
	readonly workspace: WorkspaceId;
	readonly held: CoordinatorHeld;
	readonly threads: ThreadsHeld;
	readonly shown: Shown;
	readonly route: Route;
	readonly filesPiece: readonly string[];
	readonly onFilesPiece: OnPiece;
};

/** The panel (see the file's head). */
export function Panel(props: PanelProps) {
	const { t } = useMessages(messages);
	const { workspace, shown, route } = props;
	const links = useLinks();
	switch (shown.kind) {
		case "chat":
		case "threads":
		case "context":
		case "scratchpad":
		case "files":
			return <Lists {...props} />;
		case "new":
			return (
				<Opened name={t("newThread")} to={THREADS} workspace={workspace}>
					<div className={styles.start}>
						<StartComposer
							onStarted={(session) => links.replace({ kind: "workspace", workspace: session })}
							place={workspace}
						/>
					</div>
				</Opened>
			);
		case "thread":
			return <OpenedThread {...props} session={shown.session} />;
		case "target":
			return (
				<Opened name={<TargetName target={shown.target} />} to={CONTEXT} workspace={workspace}>
					<div className={styles.hosted}>
						<HostedView
							onPiece={(piece, how) => (how === "push" ? route.go(CHAT, piece) : route.replace(CHAT, piece))}
							piece={route.inner}
							target={shown.target}
						/>
					</div>
				</Opened>
			);
	}
}

const THREADS: AppRoute = { kind: "threads" };
const CONTEXT: AppRoute = { kind: "context" };

/** The lists (and Scratchpad / Files, when enabled): on a desktop under tabs of their own, on a phone under the screen's. */
function Lists({ workspace, held, threads, shown, filesPiece, onFilesPiece }: PanelProps) {
	const narrow = useNarrowViewport();
	const hasScratchpad = useScratchpadPart() !== undefined;
	const hasFiles = useFilesPart() !== undefined;
	const tab =
		shown.kind === "context"
			? "context"
			: shown.kind === "scratchpad" && hasScratchpad
				? "scratchpad"
				: shown.kind === "files" && hasFiles
					? "files"
					: "threads";
	const content =
		tab === "context" ? (
			<ContextTab workspace={workspace} />
		) : tab === "scratchpad" ? (
			<ScratchpadTab session={held.data.session} />
		) : tab === "files" ? (
			<FilesTab onPiece={onFilesPiece} piece={filesPiece} session={held.data.session} />
		) : (
			<Overview resolve={held.can.mark} threads={threads} workspace={workspace} />
		);
	const tabs = useMemo<readonly TabName[]>(
		() => [
			"threads",
			"context",
			...(hasScratchpad ? (["scratchpad"] as const) : []),
			...(hasFiles ? (["files"] as const) : []),
		],
		[hasScratchpad, hasFiles],
	);
	if (narrow) return content;
	const waiting = threads.kind === "ready" ? threads.groups.get("waiting")!.length : 0;
	return (
		<Tabs.Root className={styles.panel} value={tab}>
			<PanelTabs tabs={tabs} waiting={waiting} workspace={workspace} />
			<Tabs.Panel
				className={tab === "scratchpad" ? styles.scratchpadBody : tab === "files" ? styles.filesBody : styles.body}
				value={tab}
			>
				{content}
			</Tabs.Panel>
		</Tabs.Root>
	);
}

/** A tab: the chat (on a phone), the threads with how many wait for the reader, what was made, scratchpad, or files. */
export type TabName = "chat" | "threads" | "context" | "scratchpad" | "files";

/** The tabs, each a step of its own, and New thread at their end for someone who may start one. */
export function PanelTabs({
	tabs,
	waiting,
	workspace,
}: {
	readonly tabs: readonly TabName[];
	readonly waiting: number;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const narrow = useNarrowViewport();
	const starts = useMayMakeIn(workspace, SessionWorkspace);
	const open = (route: AppRoute) =>
		links.open({ kind: "workspace", workspace }, { kind: "piece", piece: appRoute.format(route) });
	const openTab = (tab: TabName) => {
		lastViewStore.set(workspace, { kind: tab });
		open({ kind: tab });
	};
	const listRef = useRef<HTMLDivElement>(null);
	const [fade, setFade] = useState<{ readonly start: boolean; readonly end: boolean }>({ start: false, end: false });
	const syncFade = useCallback(() => {
		const el = listRef.current;
		if (!el) return;
		const start = el.scrollLeft > 2;
		const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
		setFade((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
	}, []);
	const tabCount = tabs.length;
	useEffect(() => {
		const el = listRef.current;
		if (!el || tabCount < 0 || waiting < 0) return;
		syncFade();
		const ro = new ResizeObserver(syncFade);
		ro.observe(el);
		return () => ro.disconnect();
	}, [syncFade, tabCount, waiting]);
	return (
		<div className={styles.tabs}>
			<Tabs.List
				className={styles.tabList}
				data-fade-end={fade.end ? "" : undefined}
				data-fade-start={fade.start ? "" : undefined}
				onScroll={syncFade}
				ref={listRef}
			>
				{tabs.map((tab) => (
					<Tabs.Tab
						className={styles.tab}
						data-coordinator-tab={tab}
						key={tab}
						onClick={() => openTab(tab)}
						value={tab}
					>
						{t(tab)}
						{tab === "threads" && waiting > 0 ? (
							<span
								aria-label={t("waitCount", waiting)}
								className={styles.badge}
								data-coordinator-waiting={waiting}
								role="img"
							>
								{waiting}
							</span>
						) : null}
					</Tabs.Tab>
				))}
			</Tabs.List>
			{!starts ? null : narrow ? (
				<IconButton
					aria-label={t("newThread")}
					data-coordinator-new=""
					hierarchy="tertiary"
					onClick={() => open(NEW)}
				>
					<AddIcon />
				</IconButton>
			) : (
				<Button data-coordinator-new="" hierarchy="tertiary" iconStart={<AddIcon />} onClick={() => open(NEW)}>
					{t("newThread")}
				</Button>
			)}
		</div>
	);
}

const NEW: AppRoute = { kind: "new" };

/** What one of the lists opened, under its bar: back to the list `to`, and its name. */
function Opened({
	workspace,
	to,
	name,
	children,
}: {
	readonly workspace: WorkspaceId;
	readonly to: AppRoute;
	readonly name: ReactNode;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	// Up to its list, in place: the entry below is the list where it was opened from there, and the browser's Back never
	// returns to what was left.
	const back = () => links.replace({ kind: "workspace", workspace }, { kind: "piece", piece: appRoute.format(to) });
	return (
		<div className={styles.panel}>
			<div className={styles.bar}>
				<IconButton aria-label={t("back")} data-coordinator-back="" hierarchy="tertiary" onClick={back}>
					<ArrowBackIcon />
				</IconButton>
				<span className={styles.barName}>{name}</span>
			</div>
			{children}
		</div>
	);
}

/** The name of what is opened, once known. */
function TargetName({ target }: { readonly target: Target }) {
	const located = useLocate(target);
	if (located.kind !== "ready") return null;
	return located.placement === "workspace" ? located.path.at(-1)?.name : located.row.name;
}

/** A thread: its session as Coding shows it, its buttons in the session's own header (`thread-head.tsx`). */
function OpenedThread({ workspace, held, session }: PanelProps & { readonly session: SessionId }) {
	const links = useLinks();
	const mark = held.can.mark;
	const action = useAction(held);
	const [, setClosed] = usePageSlot(ClosedThread, workspace);
	const resolved = held.data.threads.rows.some((note) => note.session === session && note.resolved);
	const { run, pending } = action;
	const acts = useMemo<ThreadActs>(
		() => ({
			resolve:
				mark === undefined
					? undefined
					: {
							resolved,
							pending,
							toggle: () => void run((ctx) => mark.setResolved({ thread: session, resolved: !resolved }, ctx)),
						},
			openInCoding: () => links.open({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp }),
			close: () => {
				setClosed(session);
				links.replace({ kind: "workspace", workspace }, { kind: "piece", piece: appRoute.format(THREADS) });
			},
		}),
		[mark, resolved, pending, run, session, links, setClosed, workspace],
	);
	return (
		<ThreadHead.Provider value={acts}>
			<div className={styles.frame} data-coordinator-thread={session}>
				<ErrorLine text={action.error} />
				<SessionFrame session={session} />
			</div>
		</ThreadHead.Provider>
	);
}
