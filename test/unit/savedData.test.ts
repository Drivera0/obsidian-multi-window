import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { parseSavedData, withoutLeafIds } from "../../src/savedData";

const empty = { main: { scope: null }, windows: [], layouts: [], sessions: [], folderTemplates: {}, prefs: { autoColors: true, folderColors: {}, windowZoom: {}, windowTheme: {}, focusMode: {}, homeNotes: {}, homeNotesOn: true, readingWindow: null, linkedScroll: [] } };

describe("parseSavedData", () => {
	it("reads back what the plugin saves", () => {
		const data = {
			main: { scope: { path: "Alpha", locked: true } },
			windows: [{ leafIds: ["a1", "b2"], scope: { path: "Beta", locked: false }, collapsed: { left: false, right: true } }],
			layouts: [
				{
					name: "Physics",
					layout: [{ type: "tabs", children: [] }],
					scope: { path: "Physics", locked: true },
					collapsed: { left: false, right: true },
					size: { width: 1200, height: 800 },
				},
			],
			sessions: [
				{
					name: "Study",
					main: { scope: { path: "Physics", locked: false }, bounds: { x: 0, y: 0, width: 960, height: 1040 } },
					windows: [
						{
							members: [
								{ number: 2, layout: [{ type: "split" }], scope: null, collapsed: { left: false, right: true } },
								{ number: 3, layout: [{ type: "split" }], scope: { path: "Chem", locked: true }, collapsed: { left: false, right: false } },
							],
							shown: 3,
							bounds: { x: 960, y: 0, width: 960, height: 1040 },
						},
					],
					zoom: { "2": 1.25 },
					readingWindow: 3,
					linkedScroll: [1, 2],
				},
			],
			folderTemplates: { Physics: "Templates/Lecture.md" },
			prefs: { autoColors: false, folderColors: { Physics: "blue", Chem: "none" }, windowZoom: { "1": 1.25, "3": 0.8 }, windowTheme: { "2": "light" }, focusMode: { "1": { left: true, right: false } }, homeNotes: { Physics: "Physics/Start.md" }, homeNotesOn: false, readingWindow: 3, linkedScroll: [1, 3] },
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

	it("reads back windows combined into a window", () => {
		const hidden = { number: 3, layout: [{ type: "tabs", children: [] }], scope: { path: "Beta", locked: true }, collapsed: { left: false, right: true } };
		const data = { windows: [{ leafIds: ["a1"], scope: null, collapsed: {}, number: 2, hidden: [hidden], shownIndex: 1 }] };
		const w = parseSavedData(data).windows[0];
		assert.equal(w.number, 2);
		assert.deepEqual(w.hidden, [hidden]);
		assert.equal(w.shownIndex, 1);
	});

	it("drops bad window numbers and combined windows that cannot be shown", () => {
		const data = {
			windows: [
				{
					leafIds: ["a1"],
					collapsed: {},
					number: 1,
					hidden: [
						{ number: 3, layout: [], collapsed: {} },
						{ number: "4", layout: [{}], collapsed: {} },
						{ number: 5, layout: [{ type: "tabs" }] },
						{ number: 6, layout: [{ type: "tabs" }, 7], collapsed: {} },
					],
					shownIndex: 9,
				},
			],
		};
		const w = parseSavedData(data).windows[0];
		assert.equal(w.number, undefined);
		assert.deepEqual(w.hidden?.map((h) => [h.number, h.layout.length]), [[6, 1]]);
		assert.equal(w.shownIndex, 0);
	});

	it("keeps layouts with a name and columns, the first of each name, and a sane size", () => {
		const col = [{ type: "split", children: [] }];
		const collapsed = { left: false, right: false };
		const data = {
			layouts: [
				{ name: " Notes ", layout: col, scope: null, collapsed, size: { width: 50, height: 800 } },
				{ name: "Notes", layout: col, scope: null, collapsed, size: null },
				{ name: "", layout: col, collapsed },
				{ name: "No columns", layout: [], collapsed },
				{ name: "No collapsed", layout: col },
				{ name: "Big", layout: col, scope: { path: "A", locked: false }, collapsed: { left: true }, size: { width: 1000.4, height: 700 } },
			],
		};
		assert.deepEqual(parseSavedData(data).layouts, [
			{ name: "Notes", layout: col, scope: null, collapsed, size: null },
			{ name: "Big", layout: col, scope: { path: "A", locked: false }, collapsed: { left: true, right: false }, size: { width: 1000, height: 700 } },
		]);
	});
});

describe("folderTemplates", () => {
	it("keeps only non-empty folder and template paths", () => {
		const data = { folderTemplates: { A: "T/a.md", "": "T/b.md", B: "", C: 3, D: null } };
		assert.deepEqual(parseSavedData(data).folderTemplates, { A: "T/a.md" });
		assert.deepEqual(parseSavedData({ folderTemplates: ["x"] }).folderTemplates, {});
	});
});

describe("sessions", () => {
	const member = (number: unknown) => ({ number, layout: [{ type: "split" }], scope: null, collapsed: { left: false, right: false } });
	it("drops windows with no usable members and keeps the first session of each name", () => {
		const sessions = parseSavedData({
			sessions: [
				{ name: " A ", windows: [{ members: [member(2), member(2), member(0), { number: 4 }], shown: 9 }, { members: [] }] },
				{ name: "A", windows: [] },
				{ name: "", windows: [] },
			],
		}).sessions;
		assert.equal(sessions.length, 1);
		assert.equal(sessions[0].name, "A");
		assert.deepEqual(sessions[0].windows.map((w) => [w.members.map((m) => m.number), w.shown]), [[[2], 2]]);
	});
	it("keeps only sensible bounds, zooms and numbers", () => {
		const [s] = parseSavedData({
			sessions: [
				{
					name: "B",
					main: { bounds: { x: -1920.4, y: 0, width: 800, height: 50 } },
					windows: [{ members: [member(2)], bounds: { x: 10, y: 20, width: 800.6, height: 600 } }],
					zoom: { "2": 1.5, "3": 1, x: 2 },
					readingWindow: "2",
					linkedScroll: [2, 2, -1],
				},
			],
		}).sessions;
		assert.equal(s.main.bounds, null);
		assert.deepEqual(s.windows[0].bounds, { x: 10, y: 20, width: 801, height: 600 });
		assert.deepEqual([s.zoom, s.readingWindow, s.linkedScroll], [{ "2": 1.5 }, null, [2]]);
	});
});

describe("prefs", () => {
	it("keeps automatic colors on unless turned off, and only known colors", () => {
		assert.deepEqual(parseSavedData({ prefs: { autoColors: "no", folderColors: { A: "blue", B: "teal", C: "none", "": "red" } } }).prefs, {
			autoColors: true,
			folderColors: { A: "blue", C: "none" },
			windowZoom: {},
			windowTheme: {},
			focusMode: {},
			homeNotes: {},
			homeNotesOn: true,
			readingWindow: null,
			linkedScroll: [],
		});
	});
	it("keeps linked window numbers once each", () => {
		assert.deepEqual(parseSavedData({ prefs: { linkedScroll: [1, 3, 3, 0, 2.5, "4", 5] } }).prefs.linkedScroll, [1, 3, 5]);
	});
	it("keeps a reading window only if it is a window number", () => {
		for (const [x, want] of [[1, 1], [4, 4], [0, null], [2.5, null], ["2", null]] as const) {
			assert.equal(parseSavedData({ prefs: { readingWindow: x } }).prefs.readingWindow, want);
		}
	});
	it("keeps zooms of real window numbers within the zoom steps, other than 100%", () => {
		const windowZoom = { "1": 1.5, "2": 1, "3": 9, "4": 0.1, x: 1.25, "0": 1.25, "5": "2", "6": 0.75 };
		assert.deepEqual(parseSavedData({ prefs: { windowZoom } }).prefs.windowZoom, { "1": 1.5, "6": 0.75 });
	});
	it("keeps focus mode for real window numbers, with which sidebars to open again", () => {
		const focusMode = { "1": { left: true, right: "yes" }, "2": {}, "0": { left: true }, x: { left: true }, "3": true };
		assert.deepEqual(parseSavedData({ prefs: { focusMode } }).prefs.focusMode, { "1": { left: true, right: false }, "2": { left: false, right: false } });
	});
	it("keeps light or dark for real window numbers only", () => {
		const windowTheme = { "1": "dark", "2": "light", "3": "sepia", "0": "dark", x: "light", "4": true };
		assert.deepEqual(parseSavedData({ prefs: { windowTheme } }).prefs.windowTheme, { "1": "dark", "2": "light" });
	});
});

describe("withoutLeafIds", () => {
	it("drops leaf and split ids but leaves view state alone", () => {
		const layout = [
			{
				id: "s1",
				type: "split",
				children: [{ id: "l1", type: "leaf", state: { type: "markdown", state: { file: "A.md", id: "keep" } } }],
			},
		];
		assert.deepEqual(withoutLeafIds(layout), [
			{ type: "split", children: [{ type: "leaf", state: { type: "markdown", state: { file: "A.md", id: "keep" } } }] },
		]);
		assert.equal(layout[0].id, "s1");
	});
});
