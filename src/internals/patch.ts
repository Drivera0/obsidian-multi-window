// Replacing a method of an object or a class, and putting it back. See shared.ts.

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
