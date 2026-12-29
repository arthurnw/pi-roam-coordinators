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
	type Held,
	HostedView,
	type Target,
	useAction,
	useLinks,
	useLocate,
	useMessages,
	useNarrowViewport,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { SessionFrame, StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { type ReactNode, useMemo } from "react";
import styles from "./app.module.css";
import { ContextTab } from "./context.tsx";
import type { CoordinatorKind } from "./contract.ts";
import { useMayMakeIn } from "./makes.ts";
import { messages } from "./messages.ts";
import { Overview } from "./overview.tsx";
import { type AppRoute, appRoute, CHAT, type Route, type Shown } from "./route.ts";
import { ScratchpadTab, useScratchpadPart } from "./scratchpad-tab.tsx";
import { ClosedThread, ThreadsSelecting } from "./slots.ts";
import { type ThreadActs, ThreadHead } from "./thread-head.tsx";
import type { ThreadsHeld } from "./threads-held.ts";

/** What the app reads of the Coordinator. */
export const COORDINATOR_READ = ["goal", "session", "threads"] as const;

/** The Coordinator as the app holds it. */
export type CoordinatorHeld = Held<typeof CoordinatorKind.contract, typeof COORDINATOR_READ>;

/** What the panel takes. */
export type PanelProps = {
	readonly workspace: WorkspaceId;
	readonly held: CoordinatorHeld;
	readonly threads: ThreadsHeld;
	readonly shown: Shown;
	readonly route: Route;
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

/** The lists (and Scratchpad, when enabled): on a desktop under tabs of their own, on a phone under the screen's. */
function Lists({ workspace, held, threads, shown }: PanelProps) {
	const narrow = useNarrowViewport();
	const hasScratchpad = useScratchpadPart() !== undefined;
	const tab =
		shown.kind === "context" ? "context" : shown.kind === "scratchpad" && hasScratchpad ? "scratchpad" : "threads";
	const content =
		tab === "context" ? (
			<ContextTab workspace={workspace} />
		) : tab === "scratchpad" ? (
			<ScratchpadTab session={held.data.session} />
		) : (
			<Overview resolve={held.can.mark} threads={threads} workspace={workspace} />
		);
	if (narrow) return content;
	const tabs = hasScratchpad ? DESKTOP_TABS_WITH_SCRATCHPAD : DESKTOP_TABS;
	const waiting = threads.kind === "ready" ? threads.groups.get("waiting")!.length : 0;
	const threadCount = threads.kind === "ready" ? threads.count : 0;
	return (
		<Tabs.Root className={styles.panel} value={tab}>
			<PanelTabs activeTab={tab} tabs={tabs} threadCount={threadCount} waiting={waiting} workspace={workspace} />
			<Tabs.Panel className={tab === "scratchpad" ? styles.scratchpadBody : styles.body} value={tab}>
				{content}
			</Tabs.Panel>
		</Tabs.Root>
	);
}

const DESKTOP_TABS = ["threads", "context"] as const;
const DESKTOP_TABS_WITH_SCRATCHPAD = ["threads", "context", "scratchpad"] as const;

/** A tab: the chat (on a phone), the threads with how many wait for the reader, what was made, or the scratchpad. */
export type TabName = "chat" | "threads" | "context" | "scratchpad";

/** The tabs, each a step of its own, and Select / New thread at their end. */
export function PanelTabs({
	tabs,
	activeTab,
	waiting,
	threadCount,
	workspace,
}: {
	readonly tabs: readonly TabName[];
	readonly activeTab: TabName;
	readonly waiting: number;
	readonly threadCount: number;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const narrow = useNarrowViewport();
	const starts = useMayMakeIn(workspace, SessionWorkspace);
	const [selecting, setSelecting] = usePageSlot(ThreadsSelecting, workspace);
	const open = (route: AppRoute) => {
		if (selecting) setSelecting(false);
		links.open({ kind: "workspace", workspace }, { kind: "piece", piece: appRoute.format(route) });
	};
	const showSelect = activeTab === "threads" && threadCount > 0 && !selecting;
	return (
		<div className={styles.tabs}>
			<Tabs.List>
				{tabs.map((tab) => (
					<Tabs.Tab data-coordinator-tab={tab} key={tab} onClick={() => open({ kind: tab })} value={tab}>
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
				<Tabs.Indicator />
			</Tabs.List>
			{showSelect || starts ? (
				<div className={styles.tabActs}>
					{showSelect ? (
						<Button
							data-coordinator-select=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => setSelecting(true)}
						>
							{t("select")}
						</Button>
					) : null}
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
						<Button
							data-coordinator-new=""
							hierarchy="tertiary"
							iconStart={<AddIcon />}
							onClick={() => open(NEW)}
						>
							{t("newThread")}
						</Button>
					)}
				</div>
			) : null}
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
