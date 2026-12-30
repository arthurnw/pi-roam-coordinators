import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatCoordinatorSessionName } from "../own-session.ts";

describe("formatCoordinatorSessionName", () => {
	it("appends (Coordinator) to workspace names", () => {
		assert.equal(formatCoordinatorSessionName("Pi Roam Setup"), "Pi Roam Setup (Coordinator)");
		assert.equal(formatCoordinatorSessionName("Desk"), "Desk (Coordinator)");
	});

	it("avoids duplicating (Coordinator) or prefixing empty/default names", () => {
		assert.equal(formatCoordinatorSessionName(""), "Coordinator");
		assert.equal(formatCoordinatorSessionName("   "), "Coordinator");
		assert.equal(formatCoordinatorSessionName("Coordinator"), "Coordinator");
		assert.equal(formatCoordinatorSessionName("coordinator"), "Coordinator");
		assert.equal(formatCoordinatorSessionName("Pi Roam Setup (Coordinator)"), "Pi Roam Setup (Coordinator)");
	});
});
