// Replacing a method or a property of an object or a class, and putting it back. See shared.ts.

import { warnOnce } from "./shared";

type Method = (this: unknown, ...args: unknown[]) => unknown;

/**
 * Replace the method `target[name]` (on an instance or a class prototype)
 * with `make(original)`. Returns an uninstaller, or null if it is not a method.
 *
 * Other plugins replace the same methods, in any order. Uninstalling is safe
 * whichever way they are stacked:
 *   - still on top: what was there before is put back (an own property is
 *     removed again if there was none);
 *   - another replacement was put on top since: theirs is left alone, and
 *     ours stays in the chain but only passes calls through, so nothing of
 *     this plugin runs after it has unloaded.
 */
export function replaceMethod(target: object, name: string, make: (original: Method) => Method): (() => void) | null {
	const t = target as Record<string, unknown>;
	const before = t[name];
	if (typeof before !== "function") {
		warnOnce(`method ${name}`);
		return null;
	}
	const original = before as Method;
	const had = Object.prototype.hasOwnProperty.call(t, name);
	const replacement = make(original);
	let active = true;
	const installed: Method = function (this: unknown, ...args: unknown[]) {
		return (active ? replacement : original).apply(this, args);
	};
	t[name] = installed;
	return () => {
		if (!active) return;
		active = false;
		if (t[name] !== installed) return;
		if (had) t[name] = original;
		else delete t[name];
	};
}

/**
 * Wrap `target[name]`: `wrap(call, self, args)` runs instead, and `call()`
 * runs the original with the same arguments (or with the ones it is given).
 * Returns an uninstaller (see replaceMethod), or null if it is not a method.
 */
export function wrapMethod(
	target: object,
	name: string,
	wrap: (call: (...args: unknown[]) => unknown, self: unknown, args: unknown[]) => unknown,
): (() => void) | null {
	return replaceMethod(target, name, (original) => {
		return function (this: unknown, ...args: unknown[]) {
			return wrap((...a: unknown[]) => original.apply(this, a.length ? a : args), this, args);
		};
	});
}

/** Reading and writing a property of `self`. */
export interface PropertyAccess {
	get: (self: unknown) => unknown;
	set: (self: unknown, value: unknown) => void;
}

/**
 * Replace the property `target[name]` (a field, or a getter and setter of
 * its own or of its class) with the accessors `make(before)` returns, where
 * `before` reads and writes what was there. Returns an uninstaller, or null
 * if the property cannot be redefined.
 *
 * As with replaceMethod, uninstalling is safe however other plugins are
 * stacked on the same property:
 *   - still on top: what was there before is put back (a field keeps the
 *     value last written to it; a property that was not its own is removed);
 *   - redefined on top since: theirs is left alone, and ours only passes
 *     reads and writes through to what was there before.
 * `uninstall({ value })` first writes `value` to what was there before, so a
 * field is left holding it.
 */
export function replaceProperty(
	target: object,
	name: string,
	make: (before: PropertyAccess) => PropertyAccess,
	enumerable?: boolean,
): ((final?: { value: unknown }) => void) | null {
	const own = Object.getOwnPropertyDescriptor(target, name);
	if (own && !own.configurable) {
		warnOnce(`property ${name}`);
		return null;
	}
	// A field's value lives here while our accessors stand in for it.
	let field: unknown = own && "value" in own ? own.value : undefined;
	const isField = !!own && "value" in own;
	const before: PropertyAccess = isField
		? { get: () => field, set: (_self, value) => void (field = value) }
		: own
			? { get: (self) => own.get?.call(self) as unknown, set: (self, value) => void own.set?.call(self, value) }
			: {
					get: (self) => Reflect.get(Object.getPrototypeOf(target) as object, name, self) as unknown,
					set: (self, value) => void Reflect.set(Object.getPrototypeOf(target) as object, name, value, self),
				};
	const replacement = make(before);
	let active = true;
	const get = function (this: unknown): unknown {
		return (active ? replacement : before).get(this);
	};
	const set = function (this: unknown, value: unknown): void {
		(active ? replacement : before).set(this, value);
	};
	Object.defineProperty(target, name, { configurable: true, enumerable: enumerable ?? own?.enumerable ?? false, get, set });
	return (final) => {
		if (!active) return;
		active = false;
		// A field that was not there before is made, to hold the final value.
		const makeField = !!final && !own;
		if (final) (makeField ? (v: unknown) => void (field = v) : (v: unknown) => before.set(target, v))(final.value);
		if (Object.getOwnPropertyDescriptor(target, name)?.get !== get) {
			// Redefined on top of ours: when theirs reads through ours, it gets the field.
			if (makeField) before.get = () => field;
			if (makeField) before.set = (_self, value) => void (field = value);
			return;
		}
		if (isField || makeField) Object.defineProperty(target, name, { configurable: true, enumerable: own?.enumerable ?? true, writable: own?.writable ?? true, value: field });
		else if (own) Object.defineProperty(target, name, own);
		else Reflect.deleteProperty(target, name);
	};
}
