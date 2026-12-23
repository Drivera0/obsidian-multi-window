import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { replaceMethod, replaceProperty, wrapMethod } from "../../src/internals/patch";

class Greeter {
	name = "Ada";
	greet(greeting = "Hello"): string {
		return `${greeting} ${this.name}`;
	}
}

/** What another plugin does: replace the method by hand, and put back what it saw. */
function otherPlugin(target: Greeter): () => void {
	const before = target.greet;
	const theirs = function (this: Greeter, greeting?: string) {
		return `[${before.call(this, greeting)}]`;
	};
	target.greet = theirs;
	return () => {
		if (target.greet === theirs) target.greet = before;
	};
}

const shout = (g: Greeter) => wrapMethod(g, "greet", (call) => String(call()).toUpperCase());
const ownGreet = (g: Greeter) => Object.prototype.hasOwnProperty.call(g, "greet");

describe("wrapMethod", () => {
	it("runs the wrapper with the original's `this` and arguments", () => {
		const g = new Greeter();
		const seen: unknown[] = [];
		wrapMethod(g, "greet", (call, self, args) => {
			seen.push(self, args);
			return `${String(call())}!`;
		});
		assert.equal(g.greet("Hi"), "Hi Ada!");
		assert.deepEqual(seen, [g, ["Hi"]]);
	});

	it("lets the wrapper call the original with other arguments", () => {
		const g = new Greeter();
		wrapMethod(g, "greet", (call) => call("Bonjour"));
		assert.equal(g.greet("Hi"), "Bonjour Ada");
	});

	it("is null for something that is not a method", () => {
		assert.equal(wrapMethod(new Greeter(), "name", (call) => call()), null);
		assert.equal(wrapMethod(new Greeter(), "missing", (call) => call()), null);
	});

	it("puts an instance back as it was: no own property left behind", () => {
		const g = new Greeter();
		const undo = shout(g);
		assert.equal(ownGreet(g), true);
		undo?.();
		assert.equal(ownGreet(g), false);
		assert.equal(g.greet(), "Hello Ada");
	});

	it("puts back an own method that was there before", () => {
		const g = new Greeter();
		const own = () => "own";
		g.greet = own;
		const undo = shout(g);
		assert.equal(g.greet(), "OWN");
		undo?.();
		assert.equal(g.greet, own);
	});

	it("works on a prototype, for every instance", () => {
		class Local extends Greeter {}
		Local.prototype.greet = function (this: Greeter) {
			return `Hey ${this.name}`;
		};
		const undo = wrapMethod(Local.prototype, "greet", (call) => `${String(call())}?`);
		assert.equal(new Local().greet(), "Hey Ada?");
		undo?.();
		assert.equal(new Local().greet(), "Hey Ada");
	});

	it("undoing twice does nothing the second time", () => {
		const g = new Greeter();
		const undo = shout(g);
		undo?.();
		const undoOther = otherPlugin(g);
		undo?.();
		assert.equal(g.greet(), "[Hello Ada]");
		undoOther();
	});
});

describe("with another plugin replacing the same method", () => {
	it("undone in reverse order, everything is put back", () => {
		const g = new Greeter();
		const undoOurs = shout(g);
		const undoTheirs = otherPlugin(g);
		assert.equal(g.greet(), "[HELLO ADA]");
		undoTheirs();
		assert.equal(g.greet(), "HELLO ADA");
		undoOurs?.();
		assert.equal(ownGreet(g), false);
	});

	it("undone first while theirs is on top, ours stops running and theirs stays", () => {
		const g = new Greeter();
		const undoOurs = shout(g);
		const undoTheirs = otherPlugin(g);
		undoOurs?.();
		// Theirs still works; ours only passes the call through.
		assert.equal(g.greet(), "[Hello Ada]");
		assert.equal(g.greet("Hi"), "[Hi Ada]");
		// When they undo, they put back our pass-through: still the original's result.
		undoTheirs();
		assert.equal(g.greet(), "Hello Ada");
	});

	it("put on top of theirs and undone, theirs is back untouched", () => {
		const g = new Greeter();
		const undoTheirs = otherPlugin(g);
		const theirs = g.greet;
		const undoOurs = shout(g);
		assert.equal(g.greet(), "[HELLO ADA]");
		undoOurs?.();
		assert.equal(g.greet, theirs);
		undoTheirs();
	});

	it("two of our own wrappers undo in either order", () => {
		const g = new Greeter();
		const undoA = shout(g);
		const undoB = wrapMethod(g, "greet", (call) => `${String(call())}!`);
		assert.equal(g.greet(), "HELLO ADA!");
		undoA?.();
		assert.equal(g.greet(), "Hello Ada!");
		undoB?.();
		assert.equal(g.greet(), "Hello Ada");
	});
});

describe("replaceMethod", () => {
	it("replaces a method outright", () => {
		const g = new Greeter();
		const undo = replaceMethod(g, "greet", () => () => "replaced");
		assert.equal(g.greet(), "replaced");
		undo?.();
		assert.equal(g.greet(), "Hello Ada");
	});
});

class Panel {
	pinned = false;
	get bound(): boolean {
		return this.pinned;
	}
}

/** What another plugin does to a property: redefine it over what it saw, and put that back. */
function otherPluginProperty(target: object, name: string, change: (v: unknown) => unknown): () => void {
	const seen = Object.getOwnPropertyDescriptor(target, name);
	const read = (self: unknown) => (seen ? (seen.get ? seen.get.call(self) : seen.value) : Reflect.get(Object.getPrototypeOf(target) as object, name, self));
	const get = function (this: unknown) {
		return change(read(this));
	};
	Object.defineProperty(target, name, { configurable: true, get, set: (v) => seen?.set?.call(target, v) });
	return () => {
		if (Object.getOwnPropertyDescriptor(target, name)?.get !== get) return;
		if (seen) Object.defineProperty(target, name, seen);
		else Reflect.deleteProperty(target, name);
	};
}

describe("replaceProperty on a getter of the class", () => {
	const alsoWhen = (p: Panel, on: () => boolean) => replaceProperty(p, "bound", (before) => ({ get: (self) => !!before.get(self) || on(), set: before.set }));

	it("reads through ours, which can read what was there", () => {
		const p = new Panel();
		let foreign = false;
		alsoWhen(p, () => foreign);
		assert.equal(p.bound, false);
		foreign = true;
		assert.equal(p.bound, true);
		foreign = false;
		p.pinned = true;
		assert.equal(p.bound, true);
	});

	it("is removed again: the class's getter is back, and no own property is left", () => {
		const p = new Panel();
		const undo = alsoWhen(p, () => true);
		undo?.();
		assert.equal(p.bound, false);
		assert.equal(Object.prototype.hasOwnProperty.call(p, "bound"), false);
	});

	it("undone while another plugin's is on top, ours only passes reads through", () => {
		const p = new Panel();
		const undoOurs = alsoWhen(p, () => true);
		const undoTheirs = otherPluginProperty(p, "bound", (v) => (v ? "yes" : "no"));
		assert.equal(p.bound as unknown, "yes");
		undoOurs?.();
		assert.equal(p.bound as unknown, "no");
		p.pinned = true;
		assert.equal(p.bound as unknown, "yes");
		undoTheirs();
		// They put ours back; it still only passes through.
		assert.equal(p.bound, true);
		p.pinned = false;
		assert.equal(p.bound, false);
	});

	it("undone in reverse order, everything is put back", () => {
		const p = new Panel();
		const undoOurs = alsoWhen(p, () => true);
		const undoTheirs = otherPluginProperty(p, "bound", (v) => !v);
		undoTheirs();
		assert.equal(p.bound, true);
		undoOurs?.();
		assert.equal(Object.prototype.hasOwnProperty.call(p, "bound"), false);
	});
});

describe("replaceProperty on a field", () => {
	const redirect = (o: object, cell: { v: unknown }) => replaceProperty(o, "mode", () => ({ get: () => cell.v, set: (_s, v) => void (cell.v = v) }), true);

	it("reads and writes go to ours", () => {
		const o = { mode: "a" as unknown };
		const cell = { v: "ours" as unknown };
		redirect(o, cell);
		assert.equal(o.mode, "ours");
		o.mode = "set";
		assert.equal(cell.v, "set");
		assert.deepEqual(Object.keys(o), ["mode"]);
	});

	it("is a plain field again, with the value it had or the final one given", () => {
		const o = { mode: "a" as unknown };
		redirect(o, { v: "ours" })?.();
		assert.deepEqual(Object.getOwnPropertyDescriptor(o, "mode"), { value: "a", writable: true, enumerable: true, configurable: true });
		redirect(o, { v: "ours" })?.({ value: "final" });
		assert.deepEqual(Object.getOwnPropertyDescriptor(o, "mode"), { value: "final", writable: true, enumerable: true, configurable: true });
	});

	it("a field that was not there is made to hold the final value", () => {
		const o: { mode?: unknown } = {};
		const undo = redirect(o, { v: "ours" });
		assert.equal(o.mode, "ours");
		undo?.({ value: "final" });
		assert.deepEqual(Object.getOwnPropertyDescriptor(o, "mode"), { value: "final", writable: true, enumerable: true, configurable: true });
	});

	it("undone under another plugin's, theirs reads and writes the field through ours", () => {
		for (const o of [{ mode: "a" as unknown }, {} as { mode?: unknown }]) {
			const cell = { v: "ours" as unknown };
			const undoOurs = redirect(o, cell);
			const undoTheirs = otherPluginProperty(o, "mode", (v) => `<${String(v)}>`);
			assert.equal(o.mode, "<ours>");
			undoOurs?.({ value: "final" });
			assert.equal(o.mode, "<final>");
			assert.equal(cell.v, "ours");
			undoTheirs();
			assert.equal(o.mode, "final");
			o.mode = "later";
			assert.equal(o.mode, "later");
			assert.equal(cell.v, "ours");
		}
	});

	it("is null for a property that cannot be redefined", () => {
		const o = Object.freeze({ mode: "a" });
		assert.equal(redirect(o, { v: 1 }), null);
		assert.equal(o.mode, "a");
	});
});
