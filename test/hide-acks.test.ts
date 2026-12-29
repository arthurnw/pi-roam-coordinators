import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type AckRowKind, classifyHiddenAckRows, isStandaloneAckText } from "../hide-acks.ts";

describe("coordinator ack hiding", () => {
	it("matches only standalone check-mark acknowledgements", () => {
		assert.equal(isStandaloneAckText("✓"), true);
		assert.equal(isStandaloneAckText("  ✓\n"), true);
		assert.equal(isStandaloneAckText("✓\uFE0F"), true);
		assert.equal(isStandaloneAckText("✓\uFE0E"), true);

		assert.equal(isStandaloneAckText(""), false);
		assert.equal(isStandaloneAckText("✓ Done"), false);
		assert.equal(isStandaloneAckText("Done ✓"), false);
		assert.equal(isStandaloneAckText("✓✓"), false);
		assert.equal(isStandaloneAckText("All threads finished."), false);
	});

	it("hides a standalone ack and its preceding settled report-only activity row", () => {
		const kinds: AckRowKind[] = [
			"report",
			"settled-activity",
			"ack-answer",
			"report",
			"settled-activity",
			"ack-answer",
		];
		assert.deepEqual(classifyHiddenAckRows(kinds), [false, true, true, false, true, true]);
	});

	it("hides a standalone ack even without a preceding activity row", () => {
		const kinds: AckRowKind[] = ["report", "ack-answer", "report"];
		assert.deepEqual(classifyHiddenAckRows(kinds), [false, true, false]);
	});

	it("keeps activity and prose answers visible when the coordinator writes real text", () => {
		const kinds: AckRowKind[] = ["report", "settled-activity", "other"];
		assert.deepEqual(classifyHiddenAckRows(kinds), [false, false, false]);
	});

	it("never hides a settled activity row that was not preceded by a report card", () => {
		// e.g. user turn -> activity -> ack, or edge -> activity -> ack
		const kinds: AckRowKind[] = ["other", "settled-activity", "ack-answer"];
		assert.deepEqual(classifyHiddenAckRows(kinds), [false, false, true]);
	});

	it("keeps in-progress or failed activity rows (classified as other) visible", () => {
		const kinds: AckRowKind[] = ["report", "other", "ack-answer"];
		assert.deepEqual(classifyHiddenAckRows(kinds), [false, false, true]);
	});
});
