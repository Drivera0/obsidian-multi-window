import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { replaceMethod, wrapMethod } from "../../src/internals/patch";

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
