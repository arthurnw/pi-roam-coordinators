// Pure cost rollup across a coordinator's own session and its child thread sessions, from each session's `SessionSpend`.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Spend } from "@earendil-works/pi-roam/v1/sessions";

/** Dollars spent, by kind (pi-ai's `Usage["cost"]`). */
export type Costs = {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly total: number;
};

/** Zero spend. */
export const NO_COSTS: Costs = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

/** A session included in the coordinator's rollup. */
export type SpendSession = {
	readonly session: SessionId;
	readonly name: string;
	readonly isCoordinator: boolean;
	readonly resolved: boolean;
};

/** The state of one session's spend hold, decoupled from React hooks for pure testing. */
export type SpendHoldState =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "failed" }
	| { readonly kind: "ready"; readonly spend: Spend | null }
	| { readonly kind: "readyCosts"; readonly costs: Costs };

/** Summed spend across all archived child threads of a coordinator, read from disk on the server. */
export type ArchivedSpend = {
	readonly count: number;
	readonly costs: Costs;
};

/** The state of the `CoordinatorArchivedSpend` hold, decoupled from React hooks for pure testing. */
export type ArchivedHoldState =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "failed" }
	| { readonly kind: "ready"; readonly archived: ArchivedSpend };

/** One session's rolled-up spend row for the popover list. */
export type SessionSpendRow = SpendSession & {
	readonly state: "loading" | "ready" | "unavailable" | "failed";
	readonly costs: Costs;
};

/** Rolled-up spend across the coordinator's own session, active/resolved child threads, and archived child threads. */
export type CoordinatorSpendSummary = {
	readonly costs: Costs;
	readonly rows: readonly SessionSpendRow[];
	/** Non-null when at least one archived child thread exists for this coordinator. */
	readonly archived: ArchivedSpend | null;
	readonly loadingCount: number;
	readonly readyCount: number;
	readonly unavailableCount: number;
};

/** Sums every conversation's costs (main + subagents) in one session's `Spend`. */
export function sumSessionSpend(spend: Spend): Costs {
	let input = 0;
	let output = 0;
	let cacheRead = 0;
	let cacheWrite = 0;
	let total = 0;
	for (const { costs } of spend.conversations) {
		input += costs.input;
		output += costs.output;
		cacheRead += costs.cacheRead;
		cacheWrite += costs.cacheWrite;
		total += costs.total;
	}
	return { input, output, cacheRead, cacheWrite, total };
}

/**
 * Rolls up `SessionSpend` across `sessions` (matching `holds` by index) plus optional `archivedHold`:
 * totals input/output/cacheRead/cacheWrite/total across all ready live sessions and archived child threads,
 * sorts live rows highest spend first (ready before loading before unavailable/failed, coordinator first on ties),
 * and buckets all archived child threads into a single `archived` summary when `count > 0`.
 */
export function rollupSpend(
	sessions: readonly SpendSession[],
	holds: readonly SpendHoldState[],
	archivedHold?: ArchivedHoldState,
): CoordinatorSpendSummary {
	let input = 0;
	let output = 0;
	let cacheRead = 0;
	let cacheWrite = 0;
	let total = 0;
	let loadingCount = 0;
	let readyCount = 0;
	let unavailableCount = 0;

	const rows: SessionSpendRow[] = sessions.map((session, index) => {
		const hold = holds[index];
		if (hold === undefined || hold.kind === "loading") {
			loadingCount += 1;
			return { ...session, state: "loading", costs: NO_COSTS };
		}
		if (hold.kind === "unavailable" || hold.kind === "failed") {
			unavailableCount += 1;
			return { ...session, state: hold.kind, costs: NO_COSTS };
		}
		if (hold.kind === "readyCosts") {
			const { costs } = hold;
			input += costs.input;
			output += costs.output;
			cacheRead += costs.cacheRead;
			cacheWrite += costs.cacheWrite;
			total += costs.total;
			readyCount += 1;
			return { ...session, state: "ready", costs };
		}
		if (hold.spend === null) {
			loadingCount += 1;
			return { ...session, state: "loading", costs: NO_COSTS };
		}
		const costs = sumSessionSpend(hold.spend);
		input += costs.input;
		output += costs.output;
		cacheRead += costs.cacheRead;
		cacheWrite += costs.cacheWrite;
		total += costs.total;
		readyCount += 1;
		return { ...session, state: "ready", costs };
	});

	let archived: ArchivedSpend | null = null;
	if (archivedHold?.kind === "ready" && archivedHold.archived.count > 0) {
		archived = archivedHold.archived;
		input += archived.costs.input;
		output += archived.costs.output;
		cacheRead += archived.costs.cacheRead;
		cacheWrite += archived.costs.cacheWrite;
		total += archived.costs.total;
	}

	rows.sort((a, b) => {
		const rankDiff = stateRank(a.state) - stateRank(b.state);
		if (rankDiff !== 0) return rankDiff;
		if (b.costs.total !== a.costs.total) return b.costs.total - a.costs.total;
		if (a.isCoordinator !== b.isCoordinator) return a.isCoordinator ? -1 : 1;
		return a.name.localeCompare(b.name);
	});

	return {
		costs: { input, output, cacheRead, cacheWrite, total },
		rows,
		archived,
		loadingCount,
		readyCount,
		unavailableCount,
	};
}

function stateRank(state: SessionSpendRow["state"]): number {
	return state === "ready" ? 0 : state === "loading" ? 1 : 2;
}
