import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { migrate, SCHEMA_VERSION, Store, versionOf } from "../../src/store";

const scope = { path: "Alpha", locked: true };

/** A data.json in memory: counts reads, and holds each write until `release()` is called. */
function fakeIO(initial: unknown, held = false) {
	const saved: Record<string, unknown>[] = [];
	const waiting: (() => void)[] = [];
	let loads = 0;
	let running = 0;
	let overlapped = false;
	return {
		saved,
		loads: () => loads,
		overlapped: () => overlapped,
		release: () => waiting.shift()?.(),
		io: {
			load: () => {
				loads++;
				return Promise.resolve(initial);
			},
			save: async (data: unknown) => {
				if (++running > 1) overlapped = true;
				// What saveData does: the data is turned to text when the write starts.
				const text = JSON.stringify(data);
				if (held) await new Promise<void>((done) => waiting.push(done));
				saved.push(JSON.parse(text) as Record<string, unknown>);
				running--;
			},
		},
	};
}

const tick = () => new Promise((done) => setTimeout(done, 0));

describe("versionOf", () => {
	it("is 0 for data saved before versions, or with a version that is not one", () => {
		assert.equal(versionOf(undefined), 0);
		assert.equal(versionOf({ main: { scope } }), 0);
		assert.equal(versionOf({ version: "2" }), 0);
		assert.equal(versionOf({ version: -1 }), 0);
		assert.equal(versionOf({ version: 1.5 }), 0);
		assert.equal(versionOf([1]), 0);
	});

	it("reads the saved version", () => {
		assert.equal(versionOf({ version: 1 }), 1);
		assert.equal(versionOf({ version: 7 }), 7);
	});
});

describe("migrate", () => {
	it("gives the defaults for missing or broken data", () => {
		for (const raw of [undefined, null, "x", 3, []]) {
			const data = migrate(raw);
			assert.deepEqual(data.windows, []);
			assert.equal(data.main.scope, null);
			assert.equal(data.prefs.autoColors, true);
		}
	});

	it("keeps data saved before versions (up to 0.23.0)", () => {
		const data = migrate({ main: { scope }, folderTemplates: { Physics: "Templates/Lecture.md" }, prefs: { autoColors: false } });
		assert.deepEqual(data.main.scope, scope);
		assert.deepEqual(data.folderTemplates, { Physics: "Templates/Lecture.md" });
		assert.equal(data.prefs.autoColors, false);
	});

	it("keeps what it knows of data from a newer version", () => {
		const data = migrate({ version: SCHEMA_VERSION + 5, main: { scope }, somethingNew: [1, 2] });
		assert.deepEqual(data.main.scope, scope);
		assert.equal("somethingNew" in data, false);
	});
});

describe("Store", () => {
	it("has the defaults before data.json is read", () => {
		const store = new Store(fakeIO({ main: { scope } }).io);
		assert.equal(store.data.main.scope, null);
	});

	it("reads data.json once, however often it is asked", async () => {
		const fake = fakeIO({ main: { scope } });
		const store = new Store(fake.io);
		const [a, b] = await Promise.all([store.load(), store.load()]);
		await store.load();
		assert.equal(fake.loads(), 1);
		assert.equal(a, b);
		assert.equal(store.data, a);
		assert.deepEqual(store.data.main.scope, scope);
	});

	it("writes the schema version with the data", async () => {
		const fake = fakeIO(undefined);
		const store = new Store(fake.io);
		await store.load();
		store.data.folderTemplates.Physics = "Templates/Lecture.md";
		await store.write();
		assert.equal(fake.saved.length, 1);
		assert.equal(fake.saved[0].version, SCHEMA_VERSION);
		assert.deepEqual(fake.saved[0].folderTemplates, { Physics: "Templates/Lecture.md" });
	});

	it("reads back what it wrote", async () => {
		const first = fakeIO(undefined);
		const store = new Store(first.io);
		await store.load();
		store.data.main.scope = scope;
		store.data.prefs.readingWindow = 3;
		await store.write();
		const again = new Store(fakeIO(first.saved[0]).io);
		assert.deepEqual(await again.load(), store.data);
	});

	it("runs one write at a time, and one more with the latest data for all asked meanwhile", async () => {
		const fake = fakeIO(undefined, true);
		const store = new Store(fake.io);
		await store.load();

		store.data.prefs.readingWindow = 2;
		const first = store.write();
		await tick();
		// Three changes while the first write is still running.
		const later = [3, 4, 5].map((n) => {
			store.data.prefs.readingWindow = n;
			return store.write();
		});
		fake.release();
		await tick();
		fake.release();
		await Promise.all([first, ...later]);

		assert.equal(fake.overlapped(), false);
		assert.deepEqual(
			fake.saved.map((d) => (d.prefs as { readingWindow: number }).readingWindow),
			[2, 5],
		);
	});

	it("writes again after a write that failed", async () => {
		let fail = true;
		const saved: unknown[] = [];
		const store = new Store({
			load: () => Promise.resolve(undefined),
			save: (data) => {
				if (fail) return Promise.reject(new Error("disk full"));
				saved.push(data);
				return Promise.resolve();
			},
		});
		await store.load();
		await assert.rejects(store.write(), /disk full/);
		fail = false;
		await store.write();
		assert.equal(saved.length, 1);
	});
});
