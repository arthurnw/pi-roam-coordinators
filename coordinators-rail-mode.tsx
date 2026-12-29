// Coordinators list mode for `anw.rail` (registered via `RailModes`):
// shows all coordinators with their configured avatars, waiting/working status, and active highlight.

import { Tooltip } from "@earendil-works/elanor-react";
import { idOf, type RolePlaceRow, sessionOf, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useHeldEach, useLinks, useMessages, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import type { RailCollapsedSectionProps, RailModeProps } from "anw-rail/contract.web";
import { useMemo } from "react";
import type { AvatarState } from "./avatars/state.ts";
import { WorkspaceAvatar } from "./avatars/workspace-avatar.tsx";
import { CoordinatorApp, CoordinatorKind } from "./contract.ts";
import { useCoordinators } from "./coordinators.ts";
import { messages } from "./messages.ts";
import { StatusMark } from "./status-mark.tsx";
import { useThreadsAvatarState } from "./threads-held.ts";
import { useWaiting, type Waiting } from "./waiting.ts";
import "./coordinators-rail-mode.css";

const COUNTED = 20;
const INFO = ["info"] as const;
const OWN_COORDINATOR = { kind: CoordinatorKind, from: "here" } as const;
const SESSIONS = ["children", "activity"] as const;

export function CoordinatorsRailList({ activePath, onNavigate }: RailModeProps) {
	const { t } = useMessages(messages);
	const list = useCoordinators();
	const requests = useWaiting();
	const waiting = useWaitingByPlace(requests);
	const activeSet = useMemo(() => new Set(activePath), [activePath]);

	const rows = useMemo(() => (list.kind === "ready" ? sorted(list.rows, waiting) : []), [list, waiting]);
	const counted = useMemo(
		() =>
			new Set(
				[...rows]
					.sort(lastActive)
					.slice(0, COUNTED)
					.map(({ workspace }) => workspace),
			),
		[rows],
	);

	if (list.kind === "loading") return null;
	if (list.kind === "failed") return <div className="coord-rail-empty">{list.error}</div>;
	if (rows.length === 0) return <div className="coord-rail-empty">{t("none")}</div>;

	return (
		<div className="coord-rail-list" data-coordinator-rail-list="">
			{rows.map((row) => (
				<CoordinatorRow
					active={activeSet.has(row.workspace)}
					counted={counted.has(row.workspace)}
					key={row.workspace}
					onNavigate={onNavigate}
					requests={requests}
					row={row}
					waiting={waiting.get(row.workspace) ?? 0}
				/>
			))}
		</div>
	);
}

function CoordinatorRow({
	row,
	waiting,
	requests,
	counted,
	active,
	onNavigate,
}: {
	readonly row: RolePlaceRow;
	readonly waiting: number;
	readonly requests: Waiting;
	readonly counted: boolean;
	readonly active: boolean;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const place = row.path.length > 2 ? row.path.at(-2)?.name : undefined;
	const href = links.href({ kind: "workspace", workspace: row.workspace }, { kind: "app", app: CoordinatorApp });

	return (
		<a
			aria-current={active ? "page" : undefined}
			className="coord-rail-item"
			data-active={active ? "true" : undefined}
			data-coding-row={row.workspace}
			data-coordinator-rail-place={row.workspace}
			href={href}
			onClick={() => onNavigate?.()}
		>
			<span className="coord-rail-avatar">
				<WorkspaceAvatar
					className="coord-rail-avatar-graphic"
					name={row.name}
					requests={requests}
					size={22}
					state={counted || waiting > 0 ? undefined : "idle"}
					workspace={row.workspace}
				/>
			</span>
			<span className="coord-rail-words">
				<span className="coord-rail-name">{row.name}</span>
				{place !== undefined || waiting > 0 || counted ? (
					<span className="coord-rail-sub">
						{place === undefined ? null : <span>{place}</span>}
						{waiting === 0 ? null : <span className="coord-rail-waits">{t("waitCount", waiting)}</span>}
						{counted ? <Working workspace={row.workspace} /> : null}
					</span>
				) : null}
			</span>
		</a>
	);
}

function Working({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const hold = useWorkspace(workspace, SESSIONS);
	if (hold.kind !== "ready") return null;
	const { children, activity } = hold.held.data;
	const own = activity.summary?.session;
	const working = children.rows.filter(
		(row) =>
			row.kind === SessionWorkspace.name &&
			row.presence.kind === "present" &&
			row.presence.attention === "working" &&
			sessionOf(row.workspace) !== own,
	).length;
	return working === 0 ? null : (
		<span className="coord-rail-works">
			<StatusMark reason={undefined} status="working" />
			{t("workCount", working)}
		</span>
	);
}

function sorted(rows: readonly RolePlaceRow[], waiting: ReadonlyMap<WorkspaceId, number>): readonly RolePlaceRow[] {
	const waits = ({ workspace }: RolePlaceRow) => (waiting.has(workspace) ? 1 : 0);
	return [...rows].sort((a, b) => waits(b) - waits(a) || lastActive(a, b));
}

function lastActive(a: RolePlaceRow, b: RolePlaceRow): number {
	return (b.activity?.touchedAt ?? 0) - (a.activity?.touchedAt ?? 0);
}

function useWaitingByPlace(waiting: Waiting): ReadonlyMap<WorkspaceId, number> {
	const sessions = useMemo(() => [...waiting.keys()].map((session) => ({ workspace: session })), [waiting]);
	const places = useHeldEach(Workspace, sessions, INFO);
	return useMemo(() => {
		const counts = new Map<WorkspaceId, number>();
		for (const place of places) {
			const parent = place.kind === "ready" ? place.held.data.info.parent : null;
			if (parent !== null) counts.set(parent, (counts.get(parent) ?? 0) + 1);
		}
		return counts;
	}, [places]);
}

/** Compact 52px collapsed-rail dock showing live coordinator avatars with tooltips and active state. */
export function CoordinatorsCollapsedDock({ activePath }: RailCollapsedSectionProps) {
	const { t } = useMessages(messages);
	const list = useCoordinators();
	const requests = useWaiting();
	const waiting = useWaitingByPlace(requests);
	const activeSet = useMemo(() => new Set(activePath), [activePath]);

	const rows = useMemo(() => (list.kind === "ready" ? sorted(list.rows, waiting) : []), [list, waiting]);
	const counted = useMemo(
		() =>
			new Set(
				[...rows]
					.sort(lastActive)
					.slice(0, COUNTED)
					.map(({ workspace }) => workspace),
			),
		[rows],
	);

	if (list.kind !== "ready" || rows.length === 0) return null;

	return (
		// biome-ignore lint/a11y/useSemanticElements: compact avatar group inside navigation rail.
		<div aria-label={t("coordinators")} className="coord-rail-dock" data-coordinator-rail-dock="" role="group">
			{rows.map((row) => (
				<CoordinatorDockItem
					active={activeSet.has(row.workspace)}
					counted={counted.has(row.workspace)}
					key={row.workspace}
					requests={requests}
					row={row}
					waiting={waiting.get(row.workspace) ?? 0}
				/>
			))}
		</div>
	);
}

function CoordinatorDockItem({
	row,
	waiting,
	requests,
	counted,
	active,
}: {
	readonly row: RolePlaceRow;
	readonly waiting: number;
	readonly requests: Waiting;
	readonly counted: boolean;
	readonly active: boolean;
}) {
	const live = counted || waiting > 0;
	if (!live) {
		return <CoordinatorDockLink active={active} row={row} state="idle" waiting={0} />;
	}
	return <LiveCoordinatorDockItem active={active} requests={requests} row={row} waiting={waiting} />;
}

function LiveCoordinatorDockItem({
	row,
	waiting,
	requests,
	active,
}: {
	readonly row: RolePlaceRow;
	readonly waiting: number;
	readonly requests: Waiting;
	readonly active: boolean;
}) {
	const things = useThings(row.workspace, OWN_COORDINATOR);
	const coordinator =
		things.kind === "ready"
			? things.rows.map((item) => idOf(CoordinatorKind, item)).find((id) => id !== undefined)
			: undefined;
	const state = useThreadsAvatarState(row.workspace, coordinator, requests);
	return <CoordinatorDockLink active={active} row={row} state={state} waiting={waiting} />;
}

function CoordinatorDockLink({
	row,
	state,
	waiting,
	active,
}: {
	readonly row: RolePlaceRow;
	readonly state: AvatarState;
	readonly waiting: number;
	readonly active: boolean;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const place = row.path.length > 2 ? row.path.at(-2)?.name : undefined;
	const href = links.href({ kind: "workspace", workspace: row.workspace }, { kind: "app", app: CoordinatorApp });

	const statusText =
		waiting > 0
			? t("waitCount", waiting)
			: state === "waiting"
				? t("waiting")
				: state === "working"
					? t("working")
					: state === "unread"
						? t("unread")
						: undefined;

	const detail = [place, statusText].filter((part): part is string => part !== undefined).join(" · ");
	const ariaLabel = detail ? `${row.name} (${detail})` : row.name;

	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					// biome-ignore lint/a11y/useAnchorContent: tooltip trigger renders the avatar inside the link.
					<a
						aria-current={active ? "page" : undefined}
						aria-label={ariaLabel}
						className="coord-rail-dock-item"
						data-active={active ? "true" : undefined}
						data-coordinator-dock-place={row.workspace}
						data-state={state}
						href={href}
					/>
				}
			>
				<span aria-hidden className="coord-rail-dock-avatar">
					<WorkspaceAvatar
						className="coord-rail-dock-avatar-graphic"
						name={row.name}
						size={26}
						state={state}
						workspace={row.workspace}
					/>
				</span>
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side="inline-end">
					<Tooltip.Popup data-coding-tip="">
						<span className="coord-rail-dock-tip">
							<span className="coord-rail-dock-tip-name">{row.name}</span>
							{detail ? <span className="coord-rail-dock-tip-sub">{detail}</span> : null}
						</span>
					</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
