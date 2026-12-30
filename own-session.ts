// The coordinator's own session: an ordinary session in the workspace, made by the plugin right after its Coordinator,
// named after its Coordinator workspace (`<name> (Coordinator)`) so agent-to-agent lists and switchers distinguish
// coordinators, and made anew when someone deletes it for good (in the Archive it stays the coordinator's, and comes
// back with it).

import {
	type Ctx,
	epochNow,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import type { SessionRemovedStep } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { CoordinatedWorkspace } from "./contract.ts";
import { MAKER } from "./maker.ts";
import { type Known, type Own, ownOf, placed } from "./standing.ts";
import { CoordinatorStore } from "./store.ts";
import type { Turns } from "./turns.ts";

/** Legacy / fallback name when the coordinator workspace has no distinct name. */
const LEGACY_SESSION_NAME = "Coordinator";

/** Formats the coordinator's own session name from its workspace name (e.g. `Pi Roam Setup (Coordinator)`). */
export function formatCoordinatorSessionName(placeName: string): string {
	const trimmed = placeName.trim();
	if (trimmed === "" || trimmed.toLowerCase() === "coordinator") return LEGACY_SESSION_NAME;
	if (/\(coordinator\)$/i.test(trimmed)) return trimmed;
	return `${trimmed} (Coordinator)`;
}

/** Reads the current name of a workspace (empty string if unavailable). */
async function readWorkspaceName(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	try {
		const ws = await ctx.get(Workspace, { workspace });
		return ws.info.value.present ? ws.info.value.name : "";
	} catch {
		return "";
	}
}

/**
 * Keeps the coordinator's own session named after its Coordinator workspace (`<placeName> (Coordinator)`).
 * Safe to call repeatedly: no-ops when already matching, and swallows transient/forbidden errors.
 */
export async function syncOwnSessionName(
	place: WorkspaceId,
	session: SessionId,
	ctx: Ctx<PiRoamPrincipal>,
	explicitPlaceName?: string,
): Promise<void> {
	try {
		const placeName = explicitPlaceName ?? (await readWorkspaceName(place, ctx));
		const desired = formatCoordinatorSessionName(placeName);
		const sessionWs = await ctx.get(Workspace, { workspace: session });
		if (!sessionWs.info.value.present) return;
		if (sessionWs.info.value.name === desired) return;
		if (sessionWs.setName) {
			await sessionWs.setName({ name: desired }, ctx);
		}
	} catch {
		// Best-effort name sync; never block coordinator lifecycle.
	}
}

/**
 * Sees to it that a Coordinator has its session: makes it where there is none yet and where it was deleted for good, also
 * while the plugin was off. One that is archived or was moved elsewhere is only away: its reports wait for it.
 * Also keeps the session's name synced to `<workspace name> (Coordinator)`.
 */
export async function keepOwnSession(known: Known, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const { store, coordinator, turns } = known;
	await turns.in(`own:${coordinator}`, async () => {
		const row = await ownOf(known, ctx);
		if (row.session !== "") {
			if ((await placed(row.session, ctx)) !== undefined) {
				await syncOwnSessionName(row.place, row.session, ctx);
				return;
			}
			// Left out of the answer: removed for good.
			if ((await (await ctx.get(Things, {})).archivedOf({ workspaces: [row.session] }, ctx)).length > 0) return;
		}
		// Set before the make: one that stopped before recording its session finds that session again.
		const earlier = row.making ? await unrecorded(row, ctx) : undefined;
		await store.set({ coordinator, session: "", making: true }, ctx);
		const session = earlier ?? (await made(row.place, ctx));
		await store.set({ coordinator, session, making: false }, ctx);
		const facts = { row: row.place, touchedAt: epochNow(), summary: { session } };
		await setRowFacts(await ctx.get(Things, {}), CoordinatedWorkspace, facts, ctx);
		if (earlier !== undefined) {
			await syncOwnSessionName(row.place, session, ctx);
		}
	});
}

/** Says that something was said or done in the coordinated workspace `place`: lists show when. */
export async function touched(place: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	await setRowFacts(await ctx.get(Things, {}), CoordinatedWorkspace, { row: place, touchedAt: epochNow() }, ctx);
}

/** A session removed for good: what was kept of it as a thread goes, and a coordinator that lost its own gets another. */
export function ownSessionRemoved(turns: Turns): SessionRemovedStep {
	return async (session, ctx) => {
		const store = await ctx.get(CoordinatorStore, {});
		const lost = (await store.coordinators.ofSession.page({ session }, 10, ctx)).items;
		await store.forget({ session }, ctx);
		// Gone with its workspace: nothing to make another in.
		for (const { coordinator, place } of lost)
			if ((await placed(place, ctx)) !== undefined) await keepOwnSession({ store, coordinator, turns }, ctx);
	};
}

/** A new session for the coordinator at `workspace`: shared, so everyone in the workspace talks to it, and nobody's own. */
async function made(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(Things, {});
	const name = formatCoordinatorSessionName(await readWorkspaceName(workspace, ctx));
	const args = { workspace, name, input: { shared: true }, by: MAKER };
	return sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
}

/** The session an earlier make left at its place without recording it, if there is one. */
async function unrecorded({ place, session: lost }: Own, ctx: Ctx<PiRoamPrincipal>) {
	const desired = formatCoordinatorSessionName(await readWorkspaceName(place, ctx));
	const children = await (await ctx.get(Workspace, { workspace: place })).children.watch(ctx);
	const row = children.value.rows.find(
		({ kind, name, workspace }) =>
			kind === SessionWorkspace.name && (name === desired || name === LEGACY_SESSION_NAME) && workspace !== lost,
	);
	await children.stop();
	return row === undefined ? undefined : sessionOf(row.workspace);
}
