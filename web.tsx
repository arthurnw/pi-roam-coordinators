// The coordinator plugin on the page: the coordinated workspace's look and make form, the Coordinator's Settings part
// (its goal and limit), the app (a chat beside its threads, or at home the reader's coordinators), its tile on Home,
// its `anw.rail` mode and row customizations, how reports and the agents' tools look in a transcript, and its texts.

import { defineFacet, sessionOf, Translations, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	appView,
	CallSplitIcon,
	CheckRow,
	CodeIcon,
	type Links,
	PluginTexts,
	pageHold,
	thingPage,
	useAction,
	useHost,
	workspacePage,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { entryRenderer, SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { RailCollapsedSections, RailModes, RailRowActions, RailRowCustomizers } from "anw-rail/contract.web";
import { useEffect } from "react";
import { CoordinatorAppView } from "./app.tsx";
import { CoordinatorRailIcon } from "./avatars/workspace-avatar.tsx";
import { coordinatorCards } from "./cards.ts";
import {
	COORDINATOR_SWITCHES,
	CoordinatedWorkspace,
	CoordinatorApp,
	CoordinatorKind,
	CoordinatorToolsKind,
	ReportEntry,
} from "./contract.ts";
import { CoordinatorsCollapsedDock, CoordinatorsRailList } from "./coordinators-rail-mode.tsx";
import { SessionCornerAvatarHold } from "./corner-avatar.tsx";
import { CoordinatorTile } from "./home-tile.tsx";
import { CoordinatorMake } from "./make.tsx";
import { messages } from "./messages.ts";
import { coordinatorPlugin } from "./plugin.ts";
import {
	canOpenCoordinatorChatInCoding,
	canPromoteToCoordinator,
	coordinatorOwnSession,
	hiddenCoordinatorChildren,
} from "./rail-rules.ts";
import { ReportBody } from "./report-entry.tsx";
import { appRoute, SETTINGS } from "./route.ts";
import { CoordinatorSettings, SETTINGS_READ } from "./settings.tsx";
import { ThreadHeadItem } from "./thread-head.tsx";

type PromoteRequest = {
	readonly parent: WorkspaceId;
	readonly session: WorkspaceId;
	readonly name: string;
	readonly open: Links["open"];
};

const promoteListeners = new Set<(req: PromoteRequest) => void>();

function PromoteHold() {
	const host = useHost();
	const { overlap } = useAction();
	useEffect(() => {
		const onPromote = (req: PromoteRequest) => {
			void overlap((ctx) =>
				host.root(async (root) => {
					const parent = await root.get(Workspace, { workspace: req.parent });
					if (!parent.makeWorkspace || !parent.moveWorkspace) return;
					const { workspace: coord } = await parent.makeWorkspace(
						{
							kind: CoordinatedWorkspace.name,
							name: req.name,
							input: { adoptSession: sessionOf(req.session) },
						},
						root,
					);
					await parent.moveWorkspace({ workspace: req.session, to: coord }, root);
					req.open({ kind: "workspace", workspace: coord });
				}, ctx),
			);
		};
		promoteListeners.add(onPromote);
		return () => {
			promoteListeners.delete(onPromote);
		};
	}, [host, overlap]);
	return null;
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, PromoteHold);
	pageHold(self, SessionCornerAvatarHold);
	self.contribute(PluginTexts, [
		{
			locale: "de",
			plugins: {
				[coordinatorPlugin.name]: {
					title: "Koordinator",
					description:
						"Eine Unterhaltung, die die Arbeit koordiniert: Sie teilt sie in Threads auf, jeder eine eigene Sitzung, " +
						"und alle sehen, welche arbeiten, auf sie warten oder fertig sind.",
				},
			},
		},
	]);
	workspacePage(self, CoordinatedWorkspace, {
		title: messages.message("workspace"),
		icon: CallSplitIcon,
		make: { component: CoordinatorMake },
	});
	thingPage(self, CoordinatorKind, {
		title: messages.message("coordinator"),
		icon: CallSplitIcon,
		views: [],
		configuration: true,
		settings: { component: CoordinatorSettings, read: SETTINGS_READ },
	});
	switchesPage(self, CoordinatorToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: CallSplitIcon,
		switches: COORDINATOR_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: { make: { label: messages.message("toolMake") } },
	});
	appView(self, {
		id: CoordinatorApp,
		title: messages.message("app"),
		icon: CallSplitIcon,
		component: CoordinatorAppView,
		route: appRoute,
		settingsPiece: SETTINGS,
	});
	self.contribute(SessionParts, [
		{ slot: "header", part: coordinatorPlugin.id("thread-head"), component: ThreadHeadItem },
	]);
	self.contribute(RailModes, [
		{
			id: "coordinators",
			label: messages.message("coordinators"),
			order: 10,
			defaultForApps: [CoordinatorApp],
			component: CoordinatorsRailList,
			onNew: {
				label: messages.message("newCoordinator"),
				workspaceKind: CoordinatedWorkspace.name,
			},
		},
	]);
	self.contribute(RailCollapsedSections, [
		{
			id: coordinatorPlugin.id("dock"),
			order: 20,
			component: CoordinatorsCollapsedDock,
		},
	]);
	self.contribute(RailRowCustomizers, [
		{
			kind: CoordinatedWorkspace.name,
			icon: CoordinatorRailIcon,
			app: CoordinatorApp,
			autoExpandActive: false,
			hiddenChildren: hiddenCoordinatorChildren,
			rowClass: "coord-rail-tree-row",
			actions: [
				{
					id: coordinatorPlugin.id("open-chat-in-coding"),
					title: messages.message("openChatInCoding"),
					icon: CodeIcon,
					order: 20,
					appliesTo: canOpenCoordinatorChatInCoding,
					run: async (row, _ctx, links) => {
						const own = coordinatorOwnSession(row);
						if (own === undefined) return;
						links.open({ kind: "workspace", workspace: own }, { kind: "app", app: CodingApp });
					},
				},
			],
		},
	]);
	self.contribute(RailRowActions, [
		{
			id: coordinatorPlugin.id("promote"),
			title: messages.message("promoteToCoordinator"),
			icon: CallSplitIcon,
			order: 72,
			appliesTo: canPromoteToCoordinator,
			run: async (row, _ctx, links) => {
				if (!canPromoteToCoordinator(row)) return;
				const parent = row.path[row.path.length - 2]!;
				for (const fn of promoteListeners) {
					fn({ parent, session: row.workspace, name: row.name, open: links.open });
				}
			},
		},
	]);
	entryRenderer(self, ReportEntry, ReportBody);
	coordinatorCards(self);
	homePart(self, { slot: "tile", part: coordinatorPlugin.id("tile"), component: CoordinatorTile });
});
