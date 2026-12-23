import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { Saved } from "../../src/saved";
import type { SavedLayout } from "../../src/savedData";
import { Store } from "../../src/store";

function setup(initial: unknown = undefined) {
	const writes: Record<string, unknown>[] = [];
	let loads = 0;
	let changes = 0;
	const store = new Store({
		load: () => {
			loads++;
			return Promise.resolve(initial);
		},
		save: (data) => {
			writes.push(JSON.parse(JSON.stringify(data)) as Record<string, unknown>);
			return Promise.resolve();
		},
	});
	const saved = new Saved(store, () => changes++);
	return { saved, store, writes, loads: () => loads, changes: () => changes, last: () => writes[writes.length - 1] };
}

const layout = (name: string, width = 1200): SavedLayout => ({
	name,
	layout: [{ type: "tabs" }],
	scope: null,
	collapsed: { left: false, right: false },
	size: { width, height: 800 },
});

describe("Saved layouts and sessions", () => {
	it("saves under a name, replaces the same name, and deletes", async () => {
		const { saved, last } = setup();
		await saved.layouts.save(layout("Study"));
		await saved.layouts.save(layout("Write"));
		await saved.layouts.save(layout("Study", 900));
		assert.deepEqual((await saved.layouts.all()).map((l) => [l.name, l.size?.width]), [["Study", 900], ["Write", 1200]]);
		await saved.layouts.delete("Study");
		assert.deepEqual((await saved.layouts.all()).map((l) => l.name), ["Write"]);
		assert.deepEqual((last().layouts as SavedLayout[]).map((l) => l.name), ["Write"]);
	});

	it("deleting a name that is not there changes nothing", async () => {
		const { saved } = setup();
		await saved.layouts.save(layout("Study"));
		await saved.layouts.delete("Nope");
		assert.equal((await saved.layouts.all()).length, 1);
	});

	it("can be read without waiting: empty until data.json is read", async () => {
		const { saved } = setup({ layouts: [layout("Study")], folderTemplates: { Physics: "T.md" } });
		assert.deepEqual(saved.layouts.current(), []);
		assert.deepEqual(saved.templates.current(), {});
		await saved.loaded();
		assert.deepEqual(saved.layouts.current().map((l) => l.name), ["Study"]);
		assert.deepEqual(saved.templates.current(), { Physics: "T.md" });
	});

	it("keeps layouts and sessions apart", async () => {
		const { saved } = setup();
		await saved.layouts.save(layout("Study"));
		assert.deepEqual(await saved.sessions.all(), []);
	});
});

describe("Saved templates", () => {
	it("sets and removes a folder's template", async () => {
		const { saved, last } = setup();
		await saved.templates.set("Physics", "Templates/Lecture.md");
		assert.deepEqual(await saved.templates.all(), { Physics: "Templates/Lecture.md" });
		await saved.templates.set("Physics", null);
		assert.deepEqual(await saved.templates.all(), {});
		assert.deepEqual(last().folderTemplates, {});
	});
});

describe("Saved prefs", () => {
	it("are the defaults until data.json is read, then what was saved", async () => {
		const { saved, changes } = setup({ prefs: { autoColors: false, readingWindow: 3 } });
		assert.equal(saved.prefs.get().autoColors, true);
		await saved.loaded();
		assert.equal(saved.prefs.get().autoColors, false);
		assert.equal(saved.prefs.get().readingWindow, 3);
		assert.equal(changes(), 1);
	});

	it("tell of the first read once, however often it is asked for", async () => {
		const { saved, changes, loads } = setup();
		await Promise.all([saved.loaded(), saved.loaded()]);
		await saved.loaded();
		assert.equal(changes(), 1);
		assert.equal(loads(), 1);
	});

	it("change, tell, and are written", async () => {
		const { saved, changes, last } = setup();
		await saved.loaded();
		await saved.prefs.update((p) => {
			p.windowZoom["2"] = 1.25;
		});
		assert.equal(saved.prefs.get().windowZoom["2"], 1.25);
		assert.equal(changes(), 2);
		assert.deepEqual((last().prefs as { windowZoom: unknown }).windowZoom, { "2": 1.25 });
	});

	it("a change made before data.json was read is applied to what was saved", async () => {
		const { saved } = setup({ prefs: { readingWindow: 3 } });
		await saved.prefs.update((p) => {
			p.homeNotesOn = false;
		});
		assert.equal(saved.prefs.get().readingWindow, 3);
		assert.equal(saved.prefs.get().homeNotesOn, false);
	});
});

describe("Saved.onChange", () => {
	it("tells of the first read and of every kind of change, until stopped", async () => {
		const { saved } = setup();
		let told = 0;
		const stop = saved.onChange(() => told++);
		await saved.loaded();
		assert.equal(told, 1);
		await saved.layouts.save(layout("Study"));
		await saved.layouts.delete("Study");
		await saved.templates.set("Physics", "T.md");
		await saved.prefs.update((p) => {
			p.autoColors = false;
		});
		assert.equal(told, 5);
		stop();
		await saved.templates.set("Physics", null);
		assert.equal(told, 5);
	});

	it("only the choices raise the prefs change", async () => {
		const { saved, changes } = setup();
		await saved.loaded();
		await saved.layouts.save(layout("Study"));
		await saved.templates.set("Physics", "T.md");
		assert.equal(changes(), 1);
	});
});

describe("Saved.renamePaths", () => {
	const initial = {
		folderTemplates: { Physics: "Templates/Lecture.md", Chem: "Physics/Template.md" },
		prefs: { folderColors: { Physics: "blue" }, homeNotes: { Physics: "Physics/Home.md" } },
	};
	const rename = (from: string, to: string) => (p: string) => (p === from || p.startsWith(from + "/") ? to + p.slice(from.length) : p);

	it("follows a renamed folder in templates, colors and home notes", async () => {
		const { saved, changes, writes } = setup(initial);
		await saved.loaded();
		await saved.renamePaths(rename("Physics", "Science"));
		assert.deepEqual(await saved.templates.all(), { Science: "Templates/Lecture.md", Chem: "Science/Template.md" });
		assert.deepEqual(saved.prefs.get().folderColors, { Science: "blue" });
		assert.deepEqual(saved.prefs.get().homeNotes, { Science: "Science/Home.md" });
		assert.equal(changes(), 2);
		assert.equal(writes.length, 1);
	});

	it("writes nothing when the rename touches none of them", async () => {
		const { saved, changes, writes } = setup(initial);
		await saved.loaded();
		await saved.renamePaths(rename("Other", "Else"));
		assert.equal(changes(), 1);
		assert.equal(writes.length, 0);
	});
});
