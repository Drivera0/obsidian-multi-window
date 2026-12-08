import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { parseSavedData } from "../../src/savedData";

const empty = { main: { scope: null }, windows: [] };

describe("parseSavedData", () => {
	it("reads back what the plugin saves", () => {
		const data = {
			main: { scope: { path: "Alpha", locked: true } },
			windows: [{ leafIds: ["a1", "b2"], scope: { path: "Beta", locked: false }, collapsed: { left: false, right: true } }],
		};
		assert.deepEqual(parseSavedData(data), data);
	});

	it("starts empty when there is no data.json or it is not an object", () => {
		for (const data of [null, undefined, "", 42, [], "windows"]) assert.deepEqual(parseSavedData(data), empty);
	});

	it("drops windows without leaf ids or collapsed state", () => {
		const data = { windows: [null, 7, { leafIds: "a1", collapsed: {} }, { leafIds: ["a1"] }, { leafIds: ["a1"], collapsed: null }] };
		assert.deepEqual(parseSavedData(data).windows, []);
	});

	it("keeps only string leaf ids", () => {
		const data = { windows: [{ leafIds: ["a1", 2, null, "", "b2"], collapsed: {} }] };
		assert.deepEqual(parseSavedData(data).windows[0].leafIds, ["a1", "b2"]);
	});

	it("treats anything but true as not collapsed or not locked", () => {
		const data = {
			main: { scope: { path: "Alpha", locked: "yes" } },
			windows: [{ leafIds: ["a1"], scope: { path: "Beta", locked: 1 }, collapsed: { left: "true", right: true } }],
		};
		const parsed = parseSavedData(data);
		assert.deepEqual(parsed.main.scope, { path: "Alpha", locked: false });
		assert.deepEqual(parsed.windows[0].scope, { path: "Beta", locked: false });
		assert.deepEqual(parsed.windows[0].collapsed, { left: false, right: true });
	});

	it("drops a folder whose path is missing or not text", () => {
		for (const scope of [{}, { path: 5 }, { path: "" }, "Alpha", ["Alpha"]]) {
			const data = { main: { scope }, windows: [{ leafIds: ["a1"], scope, collapsed: {} }] };
			const parsed = parseSavedData(data);
			assert.equal(parsed.main.scope, null);
			assert.equal(parsed.windows[0].scope, null);
		}
	});
});
