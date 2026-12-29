import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { coordinatorText, privateText, threadText } from "../prompts.ts";

describe("coordinator prompt", () => {
	it("tells the coordinator to surface what to test, check, or decide for user-facing work", () => {
		const text = coordinatorText({ goal: "" });
		assert.match(text, /user-facing work/i);
		assert.match(text, /what specifically to test, check, or decide/i);
		assert.match(text, /Skip implementation\s+details, file lists, and recaps/i);
	});

	it("reserves bare check-mark acks for purely internal or housekeeping runs", () => {
		const text = coordinatorText({ goal: "" });
		assert.match(text, /Reserve a bare "✓" strictly for purely internal or housekeeping runs/i);
	});

	it("includes the workspace goal when provided", () => {
		assert.match(coordinatorText({ goal: "Ship v2" }), /<goal>\nShip v2\n<\/goal>/);
		assert.match(privateText({ goal: "" }), /no written goal yet/i);
	});
});

describe("thread prompt", () => {
	it("asks threads to lead crisply and call out anything needing human verification", () => {
		const text = threadText({ goal: "" });
		assert.match(text, /crisp plain sentence on where the work stands/i);
		assert.match(text, /anything the person needs to test, verify, or decide/i);
	});
});
