import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { lowestFree, Member, neighborIndex, resolveNumbers, shownIndex } from "../../src/groupModel";

const member = (number: number, shown = false): Member<string> => ({ number, snapshot: shown ? null : "saved" });

describe("lowestFree", () => {
	it("starts at 2, after the main window", () => {
		assert.equal(lowestFree([]), 2);
	});

	it("fills the first gap", () => {
		assert.equal(lowestFree([2, 3, 5]), 4);
		assert.equal(lowestFree([3, 4]), 2);
	});
});

describe("shownIndex", () => {
	it("finds the member on screen", () => {
		assert.equal(shownIndex([member(2), member(3, true)]), 1);
		assert.equal(shownIndex([member(2)]), -1);
	});
});

describe("neighborIndex", () => {
	it("shows the next member, or the previous one for the last", () => {
		assert.equal(neighborIndex(3, 0), 1);
		assert.equal(neighborIndex(3, 1), 2);
		assert.equal(neighborIndex(3, 2), 1);
	});

	it("has no neighbor in a group of one", () => {
		assert.equal(neighborIndex(1, 0), -1);
	});
});

describe("resolveNumbers", () => {
	it("leaves distinct numbers alone", () => {
		const groups = [[member(2, true), member(4)], [member(3, true)]];
		assert.deepEqual(resolveNumbers(groups), []);
		assert.deepEqual(groups.map((g) => g.map((m) => m.number)), [[2, 4], [3]]);
	});

	it("lets the restored group keep its numbers and renumbers the other", () => {
		const fresh = [member(2, true)];
		const restored = [member(2, true), member(3)];
		const moved = resolveNumbers([fresh, restored], restored);
		assert.deepEqual(restored.map((m) => m.number), [2, 3]);
		assert.deepEqual(fresh.map((m) => m.number), [4]);
		assert.deepEqual(moved, fresh);
	});

	it("gives a member without a valid number the lowest free one", () => {
		const group = [member(0, true), member(3), member(1)];
		resolveNumbers([group]);
		assert.deepEqual(group.map((m) => m.number), [2, 3, 4]);
	});
});
