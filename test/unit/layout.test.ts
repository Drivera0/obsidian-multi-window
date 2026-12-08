import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { columnWidths, toPercents } from "../../src/layout";
import { isSameOrInside } from "../../src/paths";

const sidebar = (width: number, shown = true) => ({ sidebar: true, shown, width });
const editor = (width: number, shown = true) => ({ sidebar: false, shown, width });

describe("columnWidths", () => {
	it("keeps sidebar widths and gives the editor the rest", () => {
		assert.deepEqual(columnWidths([sidebar(250), editor(500), sidebar(300)], 1200, 60), [250, 650, 300]);
	});

	it("splits the rest between editor columns by their current widths", () => {
		assert.deepEqual(columnWidths([sidebar(200), editor(300), editor(100)], 1000, 60), [200, 600, 200]);
	});

	it("splits the rest equally when no editor column has a width yet", () => {
		assert.deepEqual(columnWidths([sidebar(200), editor(0), editor(0)], 1000, 60), [200, 400, 400]);
	});

	it("does not count a collapsed sidebar against the room", () => {
		const widths = columnWidths([sidebar(250, false), editor(500), sidebar(300)], 1200, 60);
		assert.deepEqual(widths, [250, 900, 300]);
	});

	it("never leaves the editor less than the minimum", () => {
		assert.deepEqual(columnWidths([sidebar(400), editor(100), sidebar(400)], 500, 60), [400, 60, 400]);
	});
});

describe("toPercents", () => {
	it("turns pixel widths into percentages of their sum", () => {
		assert.deepEqual(toPercents([250, 500, 250]), [25, 50, 25]);
	});

	it("clamps into Obsidian's accepted range", () => {
		assert.deepEqual(toPercents([1, 10000]), [0.5, 99.5]);
	});

	it("leaves columns without a width alone", () => {
		assert.deepEqual(toPercents([0, 100, -5]), [null, 99.5, null]);
		assert.deepEqual(toPercents([0, 0]), [null, null]);
	});
});

describe("isSameOrInside", () => {
	it("matches the folder itself and anything below it", () => {
		assert.equal(isSameOrInside("Alpha", "Alpha"), true);
		assert.equal(isSameOrInside("Alpha/Sub", "Alpha"), true);
		assert.equal(isSameOrInside("Alpha/Sub/note.md", "Alpha"), true);
	});

	it("does not match a sibling whose name starts the same", () => {
		assert.equal(isSameOrInside("Alphabet", "Alpha"), false);
		assert.equal(isSameOrInside("Alphabet/Sub", "Alpha"), false);
		assert.equal(isSameOrInside("Beta", "Alpha"), false);
	});
});
