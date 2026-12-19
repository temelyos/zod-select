import { isOperatorsOnly } from './utilities.js';

/** A select as plain data: each key selected whole, or by the keys within it. */
export interface SelectObject { [key: string]: SelectValue }

export type SelectValue = SelectObject | true;

/** The hex string of an id such as an ObjectId: what tells two of them apart. */
function hexStringOf(value: object): string | undefined {
	return (('toHexString' in value) && (typeof value.toHexString === 'function')) ? String(value.toHexString()) : undefined;
}

/**
 * Whether two operator values are the same: by value through arrays and plain objects, by time for dates, by hex string
 * for ids; any other instance only as itself.
 */
function isSameValue(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) {
		return true;
	}

	if (
		(typeof a !== 'object') || (typeof b !== 'object') || (a === null) || (b === null)
		|| (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b))
	) {
		return false;
	}

	const prototype: unknown = Object.getPrototypeOf(a);

	if (Array.isArray(a) || (prototype === Object.prototype) || (prototype === null)) {
		const mine = Object.entries(a);
		const theirs = new Map(Object.entries(b));

		return (mine.length === theirs.size) && mine.every(([key, value]) => theirs.has(key) && isSameValue(value, theirs.get(key)));
	}

	if ((a instanceof Date) && (b instanceof Date)) {
		return a.getTime() === b.getTime();
	}

	const hexString = hexStringOf(a);

	return (hexString !== undefined) && (hexString === hexStringOf(b));
}

/**
 * Two selects of one value: whole if either selects it whole (`true`, or a list's operators alone); else their keys
 * merged. A list's operators, its `$` keys, are kept: two selects giving one list different ones are refused.
 */
export function mergeSelectValue(a: SelectValue, b: SelectValue, path = ''): SelectValue {
	const isWhole = (a === true) || (b === true) || isOperatorsOnly(a) || isOperatorsOnly(b);
	const merged: SelectObject = {};

	for (const [key, value] of [...Object.entries(a === true ? {} : a), ...Object.entries(b === true ? {} : b)]) {
		const existing = merged[key];

		if (key.startsWith('$')) {
			if ((existing !== undefined) && !isSameValue(existing, value)) {
				throw new Error(`Cannot merge the selects of '${path}': they give the list different ${key}.`);
			}

			merged[key] = value;
		} else if (!isWhole) {
			merged[key] = (existing === undefined) ? value : mergeSelectValue(existing, value, path ? `${path}.${key}` : key);
		}
	}

	return (isWhole && (Object.keys(merged).length === 0)) ? true : merged;
}
