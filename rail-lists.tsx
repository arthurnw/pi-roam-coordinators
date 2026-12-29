// Reusable rail controls and lists shared between the global mobile swipe drawer and Coding's rail:
// - RailModeToggle: segmented "Coordinators | All" switch + optional "+ New" coordinator button
// - CoordinatorsRailList: all coordinators with avatars, waiting/working status, and active highlight
// - AllWorkspacesRailList: collapsible Projects & Sessions tree over Pi Roam's workspace APIs

import { IconButton } from "@earendil-works/elanor-react";
import {
	type ChildRow,
	PI_WORKSPACE,
	type RolePlaceRow,
	sessionOf,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	KeyboardArrowDownIcon,
	useHeldEach,
	useKindIcon,
	useLinks,
	useMessages,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import type { CSSProperties } from "react";
import { useMemo } from "react";
import { WorkspaceAvatar } from "./avatars/workspace-avatar.tsx";
import { CoordinatedWorkspace, CoordinatorApp } from "./contract.ts";
import { useCoordinators } from "./coordinators.ts";
import { messages } from "./messages.ts";
import type { RailMode, WorkspaceFolds } from "./rail-mode.ts";
import { useWorkspaceFolds } from "./rail-mode.ts";
import { StatusMark } from "./status-mark.tsx";
import { useWaiting } from "./waiting.ts";
import "./rail-drawer.css";

const COUNTED = 20;
const INFO = ["info"] as const;
const SESSIONS = ["children", "activity"] as const;
const ROOT_READ = ["info", "children"] as const;
const CHILDREN_READ = ["children"] as const;

/** Segmented "Coordinators | All" toggle with an optional trailing "+" button to create a new coordinator. */
export function RailModeToggle({
	mode,
	onChange,
	onNew,
}: {
	readonly mode: RailMode;
	readonly onChange: (next: RailMode) => void;
	readonly onNew?: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<div className="coord-rail-toggle-bar">
			<div
				aria-label={t("railView")}
				className="coord-rail-segmented"
				data-coordinator-mode-toggle=""
				role="tablist"
			>
				<button
					aria-selected={mode === "coordinators"}
					className="coord-rail-segment"
					data-coordinator-mode="coordinators"
					onClick={(event) => {
						event.stopPropagation();
						onChange("coordinators");
					}}
					role="tab"
					type="button"
				>
					{t("coordinators")}
				</button>
				<button
					aria-selected={mode === "all"}
					className="coord-rail-segment"
					data-coordinator-mode="all"
					onClick={(event) => {
						event.stopPropagation();
						onChange("all");
					}}
					role="tab"
					type="button"
				>
					{t("railAll")}
				</button>
			</div>
			{onNew ? (
				<IconButton
					aria-label={t("newCoordinator")}
					className="coord-rail-new-btn"
					data-coordinator-rail-new=""
					density="compact"
					hierarchy="tertiary"
					onClick={(event) => {
						event.stopPropagation();
						onNew();
					}}
				>
					<AddIcon />
				</IconButton>
			) : null}
		</div>
	);
}

/** List of all coordinators with configured avatars, waiting/working status, and active highlight. */
export function CoordinatorsRailList({
	activePath,
	onNavigate,
}: {
	readonly activePath: readonly WorkspaceId[];
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const list = useCoordinators();
	const waiting = useWaitingByPlace();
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
	counted,
	active,
	onNavigate,
}: {
	readonly row: RolePlaceRow;
	readonly waiting: number;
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
			data-coordinator-rail-place={row.workspace}
			href={href}
			onClick={() => onNavigate?.()}
		>
			<span className="coord-rail-avatar">
				<WorkspaceAvatar
					className="coord-rail-avatar-graphic"
					name={row.name}
					size={22}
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

function useWaitingByPlace(): ReadonlyMap<WorkspaceId, number> {
	const waiting = useWaiting();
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

/** Collapsible tree of all Projects, Coordinators, and Sessions under Pi (for the global mobile drawer's All tab). */
export function AllWorkspacesRailList({
	activeWorkspace,
	activePath,
	onNavigate,
}: {
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activePath: readonly WorkspaceId[];
	readonly onNavigate?: () => void;
}) {
	const root = useWorkspace(PI_WORKSPACE, ROOT_READ);
	const { folds, setFold } = useWorkspaceFolds();
	const activeAncestors = useMemo(
		() => new Set<string>(activePath.length > 1 ? activePath.slice(0, -1) : []),
		[activePath],
	);

	if (root.kind !== "ready") return null;

	const rootId = root.held.data.info.workspace;
	return (
		<ul className="coord-tree-list" data-coordinator-rail-all="">
			{root.held.data.children.rows.map((row) => (
				<TreeNode
					activeAncestors={activeAncestors}
					activeWorkspace={activeWorkspace}
					depth={0}
					folds={folds}
					key={row.workspace}
					onNavigate={onNavigate}
					onSetFold={setFold}
					path={[rootId, row.workspace]}
					row={row}
				/>
			))}
		</ul>
	);
}

function TreeChildren({
	workspace,
	depth,
	path,
	activeWorkspace,
	activeAncestors,
	folds,
	onSetFold,
	onNavigate,
}: {
	readonly workspace: WorkspaceId;
	readonly depth: number;
	readonly path: readonly WorkspaceId[];
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeAncestors: ReadonlySet<string>;
	readonly folds: WorkspaceFolds;
	readonly onSetFold: (workspace: WorkspaceId, open: boolean) => void;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const hold = useWorkspace(workspace, CHILDREN_READ);
	if (hold.kind !== "ready") return null;
	const rows = hold.held.data.children.rows;
	if (rows.length === 0) {
		return (
			<li className="coord-tree-quiet" style={{ "--tree-depth": depth } as CSSProperties}>
				{t("railEmptyPlace")}
			</li>
		);
	}
	return (
		<>
			{rows.map((row) => (
				<TreeNode
					activeAncestors={activeAncestors}
					activeWorkspace={activeWorkspace}
					depth={depth}
					folds={folds}
					key={row.workspace}
					onNavigate={onNavigate}
					onSetFold={onSetFold}
					path={[...path, row.workspace]}
					row={row}
				/>
			))}
		</>
	);
}

function TreeNode({
	row,
	depth,
	path,
	activeWorkspace,
	activeAncestors,
	folds,
	onSetFold,
	onNavigate,
}: {
	readonly row: ChildRow;
	readonly depth: number;
	readonly path: readonly WorkspaceId[];
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeAncestors: ReadonlySet<string>;
	readonly folds: WorkspaceFolds;
	readonly onSetFold: (workspace: WorkspaceId, open: boolean) => void;
	readonly onNavigate?: () => void;
}) {
	const links = useLinks();
	const railRows = useRegistry(CodingRailRows);
	const iconOf = useKindIcon();

	const isSession = row.kind === SessionWorkspace.name;
	const isCoordinator = row.kind === CoordinatedWorkspace.name;
	const foldable = !isSession && row.presence.kind === "present";
	// Respect explicit user folds first; untouched Coordinators default collapsed so child threads don't auto-expand,
	// while untouched Projects/folders open when they contain the active workspace.
	const explicit = folds[row.workspace];
	const isOpen =
		foldable && (explicit !== undefined ? explicit : !isCoordinator && activeAncestors.has(row.workspace));
	const active = activeWorkspace === row.workspace;

	const href = links.href(
		{ kind: "workspace", workspace: row.workspace },
		{ kind: "app", app: isCoordinator ? CoordinatorApp : CodingApp },
	);

	const status =
		isSession && row.presence.kind === "present"
			? row.presence.attention === "working"
				? ("working" as const)
				: row.presence.attention === "failed"
					? ("failed" as const)
					: row.presence.attention === "needs-you"
						? ("unread" as const)
						: undefined
			: undefined;

	const CustomIcon = !isSession && !isCoordinator ? railRows?.get(row.kind)?.icon : undefined;
	const KindIcon = !isSession && !isCoordinator && !CustomIcon ? iconOf(row.kind) : undefined;
	const railRow: RailRow | undefined = CustomIcon
		? {
				kind: "workspace",
				workspace: row.workspace,
				workspaceKind: row.kind,
				name: row.name,
				path,
				presence: row.presence,
				access: row.presence.kind === "present" ? row.presence.access : undefined,
			}
		: undefined;

	return (
		<li>
			<div
				className="coord-tree-row"
				data-active={active ? "true" : undefined}
				data-foldable={foldable ? "true" : undefined}
				data-kind={isCoordinator ? "coordinator" : isSession ? "session" : "place"}
				style={{ "--tree-depth": depth } as CSSProperties}
			>
				<a
					aria-current={active ? "page" : undefined}
					className="coord-tree-link"
					href={href}
					onClick={() => onNavigate?.()}
				>
					{isCoordinator ? (
						<span className="coord-tree-icon coord-tree-avatar">
							<WorkspaceAvatar name={row.name} size={20} workspace={row.workspace} />
						</span>
					) : CustomIcon && railRow ? (
						<span className="coord-tree-icon">
							<CustomIcon row={railRow} />
						</span>
					) : KindIcon ? (
						<span className="coord-tree-icon">
							<KindIcon />
						</span>
					) : null}
					<span className="coord-tree-name">{row.name}</span>
					{status ? (
						<span className="coord-tree-end">
							<StatusMark reason={undefined} status={status} />
						</span>
					) : null}
				</a>
				{foldable ? (
					<button
						aria-expanded={isOpen}
						aria-label={row.name}
						className="coord-tree-fold"
						onClick={(event) => {
							event.stopPropagation();
							onSetFold(row.workspace, !isOpen);
						}}
						type="button"
					>
						<KeyboardArrowDownIcon />
					</button>
				) : null}
			</div>
			{isOpen ? (
				<ul className="coord-tree-list">
					<TreeChildren
						activeAncestors={activeAncestors}
						activeWorkspace={activeWorkspace}
						depth={depth + 1}
						folds={folds}
						onNavigate={onNavigate}
						onSetFold={onSetFold}
						path={path}
						workspace={row.workspace}
					/>
				</ul>
			) : null}
		</li>
	);
}
