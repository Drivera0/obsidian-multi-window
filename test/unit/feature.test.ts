import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { Feature, loadFeatures } from "../../src/feature";

type Log = string[];
const feature = (id: string, fail = false): Feature<Log> => ({
	id,
	load: (log) => {
		if (fail) throw new Error(`${id} broke`);
		log.push(id);
	},
});

describe("loadFeatures", () => {
	it("loads every feature, in order, with the core", () => {
		const log: Log = [];
		const failed = loadFeatures([feature("a"), feature("b"), feature("c")], log, () => assert.fail("nothing fails"));
		assert.deepEqual(log, ["a", "b", "c"]);
		assert.deepEqual(failed, []);
	});

	it("skips a feature that throws and loads the ones after it", () => {
		const log: Log = [];
		const errors: string[] = [];
		const failed = loadFeatures([feature("a"), feature("b", true), feature("c"), feature("d", true)], log, (id, err) => errors.push(`${id}: ${(err as Error).message}`));
		assert.deepEqual(log, ["a", "c"]);
		assert.deepEqual(failed, ["b", "d"]);
		assert.deepEqual(errors, ["b: b broke", "d: d broke"]);
	});

	it("does nothing with no features", () => {
		assert.deepEqual(loadFeatures([], [] as Log, () => assert.fail("nothing fails")), []);
	});
});
