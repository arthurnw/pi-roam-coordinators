// Hides standalone "✓" coordinator acknowledgement turns (and their preceding settled, error-free
// report-only activity row) in the Coordinator chat transcript while leaving behind-the-scenes
// verification, resolve calls, read marks, and all normal prose messages intact.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { type RefObject, useEffect } from "react";
import { ReportEntry } from "./contract.ts";

/** Attribute applied to transcript row wrappers that should be visually collapsed. */
export const HIDDEN_ACK_ATTR = "data-coordinator-ack-hidden";

/** Transcript row classification used to decide which rows belong to a silent ack turn. */
export type AckRowKind = "report" | "ack-answer" | "settled-activity" | "other";

const RICH_CONTENT_SELECTOR = "img, svg, canvas, video, audio, iframe, pre, table, blockquote, ul, ol, hr, a, button";
const REPORT_SELECTOR = `[data-transcript-entry="${ReportEntry.kind}"]`;

/** True when `text` is only the coordinator's minimal "✓" acknowledgement. */
export function isStandaloneAckText(text: string): boolean {
	return text.replace(/[\uFE0E\uFE0F]/g, "").trim() === "✓";
}

/**
 * Given the ordered row kinds in a coordinator transcript list, returns a boolean mask of rows to hide:
 * - every standalone "✓" assistant answer row
 * - any settled, error-free activity row sandwiched directly between a thread report card and a "✓" answer
 */
export function classifyHiddenAckRows(kinds: readonly AckRowKind[]): boolean[] {
	const hidden = new Array<boolean>(kinds.length).fill(false);
	for (let i = 0; i < kinds.length; i++) {
		if (kinds[i] !== "ack-answer") continue;
		hidden[i] = true;
		if (i >= 2 && kinds[i - 1] === "settled-activity" && kinds[i - 2] === "report") {
			hidden[i - 1] = true;
		}
	}
	return hidden;
}

/** Classifies a single `PlainList` row element (`div[data-row-key]`). */
function kindOfRow(row: Element): AckRowKind {
	if (row.querySelector(REPORT_SELECTOR) !== null) return "report";
	const answer = row.querySelector("[data-transcript-answer]");
	if (answer !== null) {
		const markdown = answer.querySelector("[data-transcript-markdown]");
		if (
			markdown !== null &&
			markdown.querySelector(RICH_CONTENT_SELECTOR) === null &&
			isStandaloneAckText(markdown.textContent ?? "")
		) {
			return "ack-answer";
		}
		return "other";
	}
	if (
		row.querySelector("[data-transcript-activity]") !== null &&
		row.querySelector("[data-transcript-working]") === null &&
		row.querySelector('[data-semantic="negative"]') === null
	) {
		return "settled-activity";
	}
	return "other";
}

/** Marks or unmarks hidden ack rows inside every transcript list under `root`. */
export function syncHiddenAckRows(root: ParentNode, kindCache?: WeakMap<Element, AckRowKind>): void {
	const lists = root.querySelectorAll("[data-transcript-scroller] [data-selectable]");
	for (const list of lists) {
		const rows = Array.from(list.children).filter((child) => child.hasAttribute("data-row-key"));
		const kinds = rows.map((row) => {
			const cached = kindCache?.get(row);
			if (cached !== undefined) return cached;
			const kind = kindOfRow(row);
			kindCache?.set(row, kind);
			return kind;
		});
		const hidden = classifyHiddenAckRows(kinds);
		for (let i = 0; i < rows.length; i++) {
			const row = rows[i]!;
			const shouldHide = hidden[i]!;
			const wasHidden = row.hasAttribute(HIDDEN_ACK_ATTR);
			if (shouldHide && !wasHidden) {
				row.setAttribute(HIDDEN_ACK_ATTR, "");
			} else if (!shouldHide && wasHidden) {
				row.removeAttribute(HIDDEN_ACK_ATTR);
			}
		}
	}
}

/**
 * Invalidates cached row classifications touched by `records` and returns `true` if any mutation may affect
 * transcript rows (ignoring unrelated subtrees such as composer typing).
 */
export function invalidateAckCacheForMutations(
	records: readonly Pick<MutationRecord, "type" | "target">[],
	kindCache: WeakMap<Element, AckRowKind>,
): boolean {
	let relevant = false;
	for (const record of records) {
		const target = record.target;
		const el = target instanceof Element ? target : target.parentElement;
		if (el === null) continue;
		if (el.closest("[data-composer]") !== null) continue;
		const row = el.closest("[data-row-key]");
		if (row !== null) {
			kindCache.delete(row);
			relevant = true;
			continue;
		}
		if (record.type === "childList") {
			if (
				el.hasAttribute("data-selectable") ||
				el.closest("[data-transcript-scroller]") !== null ||
				el.querySelector("[data-transcript-scroller]") !== null
			) {
				relevant = true;
			}
		}
	}
	return relevant;
}

/** Keeps standalone "✓" ack turns hidden in the Coordinator chat container hosted at `ref`. */
export function useHideCoordinatorAcks(ref: RefObject<HTMLDivElement | null>, session: SessionId | null): void {
	useEffect(() => {
		const root = ref.current;
		if (root === null || session === null || typeof MutationObserver === "undefined") return;
		const kindCache = new WeakMap<Element, AckRowKind>();
		syncHiddenAckRows(root, kindCache);
		let frame: number | undefined;
		const schedule = () => {
			if (frame !== undefined) return;
			frame = requestAnimationFrame(() => {
				frame = undefined;
				syncHiddenAckRows(root, kindCache);
			});
		};
		const observer = new MutationObserver((records) => {
			if (invalidateAckCacheForMutations(records, kindCache)) schedule();
		});
		observer.observe(root, { childList: true, subtree: true, characterData: true });
		return () => {
			observer.disconnect();
			if (frame !== undefined) cancelAnimationFrame(frame);
		};
	}, [ref, session]);
}
