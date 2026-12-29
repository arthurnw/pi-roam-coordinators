// Global mobile swipeable rail drawer (pageHold): available across all non-Coding apps (Coordinator, Home, Plugins,
// Settings, etc.) on narrow viewports. Uses pi.coding's useDrawerSwipe so edge back-swipe, horizontal scrollers,
// text inputs, and keyboard dismissal behave identically to the Coding app. Steps aside when CodingApp is active.

import { Drawer, IconButton } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	AddThing,
	CallSplitIcon,
	DockToRightIcon,
	homePath,
	MenuIcon,
	useLinkHref,
	useMe,
	useMessages,
	useNarrowViewport,
	usePageView,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem, usePhoneNavigation, useSharedPhoneBar } from "@earendil-works/pi-roam/v1/web/chrome";
import { useDrawerSwipe } from "@earendil-works/pi-roam/v1/web/coding";
import { useModalRouteView, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useCallback, useEffect, useMemo, useRef } from "react";
import { CoordinatedWorkspace, CoordinatorApp } from "./contract.ts";
import { usePiToMakeIn } from "./coordinators.ts";
import { messages } from "./messages.ts";
import { coordinatorPlugin } from "./plugin.ts";
import { AllWorkspacesRailList, CoordinatorsRailList, RailModeToggle } from "./rail-lists.tsx";
import { useRailMode } from "./rail-mode.ts";
import "./rail-drawer.css";

const DRAWER_SHEET = "coord-rail";
const NEW_SHEET = "coord-rail-new";

/** Page-level hold mounting the global mobile rail drawer outside CodingApp. */
export function GlobalRailDrawerHold() {
	const narrow = useNarrowViewport();
	const me = useMe();
	const page = usePageView();
	const inCoding = page.kind === "app" && page.app.id === CodingApp;
	const bare = page.kind === "loading" || (page.kind === "app" && page.app.chrome === "app");

	if (!narrow || !me || inCoding || bare) return null;
	return <ActiveMobileRailDrawer />;
}

function ActiveMobileRailDrawer() {
	const { t } = useMessages(messages);
	const route = useRoute();
	const modal = useModalRouteView();
	const sheet = useSheet();
	const shared = useSharedPhoneBar();
	const based = useLinkHref();
	const pi = usePiToMakeIn();
	const [mode, setMode] = useRailMode("coordinators");

	const drawerOpen = sheet.isOpen(DRAWER_SHEET);
	const newOpen = sheet.isOpen(NEW_SHEET);
	const { open, close } = sheet;
	const openDrawer = useCallback(() => open(DRAWER_SHEET), [open]);
	const openNew = useCallback(() => open(NEW_SHEET), [open]);

	// Track the page's <main> element for swipe-to-open and touch-action styling.
	const mainRef = useRef<HTMLElement | null>(null);
	useEffect(() => {
		const sync = () => {
			const el = document.querySelector("main");
			if (mainRef.current && mainRef.current !== el) {
				mainRef.current.removeAttribute("data-coordinator-mobile-swipe");
			}
			mainRef.current = el;
			if (el) el.setAttribute("data-coordinator-mobile-swipe", "");
		};
		sync();
		const observer = new MutationObserver(sync);
		observer.observe(document.body, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			mainRef.current?.removeAttribute("data-coordinator-mobile-swipe");
			mainRef.current = null;
		};
	}, []);

	const swipeEnabled = modal.kind === "none" && !newOpen;
	const swipe = useDrawerSwipe({
		side: "start",
		within: mainRef,
		enabled: swipeEnabled,
		open: drawerOpen,
		onOpen: openDrawer,
	});

	const opening = drawerOpen || swipe.swiping;
	useEffect(() => {
		const focused = document.activeElement;
		if (opening && focused instanceof HTMLElement && mainRef.current?.contains(focused)) {
			focused.blur();
		}
	}, [opening]);

	const activePath: readonly WorkspaceId[] = route.kind === "target" ? route.path : [];
	const activeWorkspace: WorkspaceId | undefined =
		route.kind === "target" && (route.target.kind === "workspace" || route.target.kind === "thing")
			? route.target.workspace
			: undefined;

	const button = useMemo(
		() => (
			<IconButton
				aria-label={t("openRail")}
				className={shared ? undefined : "coord-rail-open-btn"}
				data-coordinator-rail-open=""
				density={shared ? "default" : "compact"}
				hierarchy="tertiary"
				onClick={openDrawer}
			>
				{shared ? <DockToRightIcon /> : <MenuIcon />}
			</IconButton>
		),
		[openDrawer, shared, t],
	);

	const belowBar = shared ? "coord-rail-below-bar" : undefined;

	return (
		<>
			{shared ? (
				<SharedPhoneRailButton rail={button} />
			) : (
				<TitleBarItem id={coordinatorPlugin.id("rail-open")}>{button}</TitleBarItem>
			)}
			<Drawer.Root
				onOpenChange={(nextOpen) => {
					if (!nextOpen) close();
				}}
				open={opening}
				swipeDirection="left"
			>
				<Drawer.Portal keepMounted>
					<Drawer.Backdrop className={belowBar} ref={swipe.backdrop} />
					<Drawer.Viewport className={belowBar}>
						<Drawer.Popup
							className="coord-rail-drawer"
							data-coordinator-drawer={opening ? "" : undefined}
							initialFocus={swipe.swiping ? false : undefined}
							ref={swipe.popup}
						>
							<Drawer.Title className="coord-rail-sr-only">{t("coordinators")}</Drawer.Title>
							<div className="coord-rail-header">
								<RailModeToggle mode={mode} onChange={setMode} onNew={pi ? openNew : undefined} />
							</div>
							<div className="coord-rail-scroll">
								{mode === "coordinators" ? (
									<CoordinatorsRailList activePath={activePath} onNavigate={close} />
								) : (
									<AllWorkspacesRailList
										activePath={activePath}
										activeWorkspace={activeWorkspace}
										onNavigate={close}
									/>
								)}
							</div>
							<div className="coord-rail-foot">
								<a className="coord-rail-foot-link" href={based(homePath([], CoordinatorApp))} onClick={close}>
									<CallSplitIcon />
									{t("all")}
								</a>
								<a className="coord-rail-foot-link" href={based(homePath([], CodingApp))} onClick={close}>
									<DockToRightIcon />
									{t("coding")}
								</a>
							</div>
						</Drawer.Popup>
					</Drawer.Viewport>
				</Drawer.Portal>
			</Drawer.Root>
			{newOpen && pi !== undefined ? (
				<AddThing
					onAdded={close}
					onClose={close}
					opens
					start={{ kind: CoordinatedWorkspace.name }}
					workspace={pi}
				/>
			) : null}
		</>
	);
}

function SharedPhoneRailButton({ rail }: { readonly rail: ReactNode }) {
	usePhoneNavigation({ rail, row: null, notice: undefined });
	return null;
}
