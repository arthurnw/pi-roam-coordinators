// The app (`anw.coordinators.app`). In a coordinated workspace, wherever it is: the chat with its coordinator beside
// its threads (`workspace-screen.tsx`). At home, or at Pi: the coordinators the reader sees anywhere (`home.tsx`).
// Anywhere else it says that it can't show the place.

import { ButtonLink, Container } from "@earendil-works/elanor-react";
import { type PathRow, Pi, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AppCannotShow,
	type AppProps,
	DockToRightIcon,
	homePath,
	type Target,
	useLinkHref,
	useLinks,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import styles from "./app.module.css";
import { CoordinatedWorkspace, CoordinatorApp } from "./contract.ts";
import { GuestScreen } from "./guest.tsx";
import { CoordinatorsHome } from "./home.tsx";
import { messages } from "./messages.ts";
import { coordinatorPlugin } from "./plugin.ts";
import type { AppRoute, Focus } from "./route.ts";
import { WorkspaceScreen } from "./workspace-screen.tsx";

/** The app (see the file's head). */
export function CoordinatorAppView({ path, focus, route }: AppProps<AppRoute>) {
	const at = path.findLast(({ kind }) => kind === CoordinatedWorkspace.name);
	const body =
		at === undefined ? (
			path.length <= 1 && (focus === null || focus.kind === "workspace") ? (
				<CoordinatorsHome />
			) : (
				<Container className={styles.page}>
					{focus === null ? null : <AppCannotShow app={CoordinatorApp} target={focus} />}
				</Container>
			)
		) : !at.present ? (
			<GuestScreen session={sessionIn(path)} />
		) : (
			<WorkspaceScreen
				focus={focusOf(focus, at.workspace, sessionIn(path))}
				key={at.workspace}
				name={at.name}
				route={route}
				target={focus}
				workspace={at.workspace}
			/>
		);
	return (
		<>
			<CodingBarItem path={path} />
			{body}
		</>
	);
}

/** One-click link back to the Coding app (and its side rail), opening the parent project when there is one.
 * Hidden on narrow viewports where the global mobile rail drawer already provides the menu button and All/Coding switcher. */
function CodingBarItem({ path }: { readonly path: readonly PathRow[] }) {
	const narrow = useNarrowViewport();
	const { t } = useMessages(messages);
	const links = useLinks();
	const based = useLinkHref();
	if (narrow) return null;
	const atIndex = path.findLastIndex(({ kind }) => kind === CoordinatedWorkspace.name);
	const parent = atIndex > 0 ? path[atIndex - 1] : undefined;
	const href =
		parent?.present && parent.kind !== Pi.name
			? links.href({ kind: "workspace", workspace: parent.workspace }, { kind: "app", app: CodingApp })
			: based(homePath([], CodingApp));
	return (
		<TitleBarItem id={coordinatorPlugin.id("coding-link")}>
			<ButtonLink
				data-coordinator-bar-coding=""
				density="compact"
				hierarchy="tertiary"
				href={href}
				iconStart={<DockToRightIcon />}
			>
				{t("coding")}
			</ButtonLink>
		</TitleBarItem>
	);
}

function sessionIn(path: readonly PathRow[]): SessionId | undefined {
	const last = path.at(-1);
	return last?.kind === SessionWorkspace.name ? sessionOf(last.workspace) : undefined;
}

/** What the address names in the coordinated workspace `workspace`, `session` the session it is at. */
function focusOf(focus: Target | null, workspace: string, session: SessionId | undefined): Focus {
	if (focus?.kind === "thing") return { kind: "thing", workspace: focus.workspace, thing: focus.thing };
	if (focus?.kind !== "workspace" || focus.workspace === workspace) return { kind: "here" };
	return session === undefined ? { kind: "place", workspace: focus.workspace } : { kind: "session", session };
}
