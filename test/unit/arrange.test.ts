import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { arrange, gridShape } from "../../src/arrange";

const area = { x: 0, y: 40, width: 1920, height: 1000 };

describe("gridShape", () => {
	it("puts windows side by side in columns", () => {
		assert.deepEqual(gridShape(3, "columns"), { columns: 3, rows: 1 });
	});
	it("makes grids as square as possible", () => {
		assert.deepEqual(gridShape(1, "grid"), { columns: 1, rows: 1 });
		assert.deepEqual(gridShape(2, "grid"), { columns: 2, rows: 1 });
		assert.deepEqual(gridShape(4, "grid"), { columns: 2, rows: 2 });
		assert.deepEqual(gridShape(5, "grid"), { columns: 3, rows: 2 });
		assert.deepEqual(gridShape(0, "grid"), { columns: 0, rows: 0 });
	});
});

describe("arrange", () => {
	it("splits the area into equal columns that cover it exactly", () => {
		assert.deepEqual(arrange(area, 3, "columns"), [
			{ x: 0, y: 40, width: 640, height: 1000 },
			{ x: 640, y: 40, width: 640, height: 1000 },
			{ x: 1280, y: 40, width: 640, height: 1000 },
		]);
	});
	it("rounds to whole pixels without gaps", () => {
		const rects = arrange({ x: 10, y: 0, width: 1000, height: 700 }, 3, "columns");
		assert.deepEqual(rects.map((r) => r.width), [333, 334, 333]);
		assert.equal(rects[2].x + rects[2].width, 1010);
	});
	it("lets the last row of a grid share its width", () => {
		const rects = arrange(area, 3, "grid");
		assert.deepEqual(rects, [
			{ x: 0, y: 40, width: 960, height: 500 },
			{ x: 960, y: 40, width: 960, height: 500 },
			{ x: 0, y: 540, width: 1920, height: 500 },
		]);
	});
});
