// Wrapping a method of an object or a class, and putting it back. See shared.ts.

import { warnOnce } from "./shared";

/** Set `target[name] = value` as an own property; the uninstaller puts back what was there. */
export function setOwn(target: Record<string, unknown>, name: string, value: unknown): () => void {
	const had = Object.prototype.hasOwnProperty.call(target, name);
	const before = target[name];
	target[name] = value;
	return () => {
		if (target[name] !== value) return;
		if (had) target[name] = before;
		else delete target[name];
	};
}

/**
 * Wrap `target[name]` (a method on an instance or a class prototype):
 * `wrap(call, self, args)` runs instead, and `call()` runs the original with
 * the same arguments. Returns an uninstaller, or null if it is not a method.
 */
export function wrapMethod(
	target: object,
	name: string,
	wrap: (call: (...args: unknown[]) => unknown, self: unknown, args: unknown[]) => unknown,
): (() => void) | null {
	const t = target as Record<string, unknown>;
	const original = t[name];
	if (typeof original !== "function") {
		warnOnce(`method ${name}`);
		return null;
	}
	const fn = original as (...args: unknown[]) => unknown;
	const wrapped = function (this: unknown, ...args: unknown[]) {
		return wrap((...a: unknown[]) => fn.apply(this, a.length ? a : args), this, args);
	};
	return setOwn(t, name, wrapped);
}
