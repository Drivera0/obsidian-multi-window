import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { autoColor, COLORS, windowColor } from "../../src/colors";

describe("autoColor", () => {
	it("gives the main window none and pop-outs a color from 2 up, wrapping around", () => {
		assert.equal(autoColor(1), null);
		assert.equal(autoColor(2), COLORS[0]);
		assert.equal(autoColor(9), COLORS[7]);
		assert.equal(autoColor(10), COLORS[0]);
		assert.equal(autoColor(2.5), null);
	});
});

describe("windowColor", () => {
	const colors = { Physics: "blue", "Physics/Labs": "green", Chem: "none" } as const;
	it("uses the folder's color, or the nearest folder above with one", () => {
		assert.equal(windowColor(3, "Physics", colors, true), "blue");
		assert.equal(windowColor(3, "Physics/Labs/Week 1", colors, true), "green");
		assert.equal(windowColor(3, "Physics/Lectures", colors, true), "blue");
	});
	it("gives no color to a folder set to none, even with automatic colors on", () => {
		assert.equal(windowColor(3, "Chem", colors, true), null);
	});
	it("falls back to the number's color only when automatic colors are on", () => {
		assert.equal(windowColor(3, "Biology", colors, true), autoColor(3));
		assert.equal(windowColor(3, null, colors, false), null);
		assert.equal(windowColor(1, "Physics", colors, false), "blue");
	});
});
