/** A select as plain data: each key selected whole, or by the keys within it. */
export interface SelectObject { [key: string]: SelectValue }

export type SelectValue = SelectObject | true;

/** Whether `select` gives a list operators: a `$` key. */
function hasOperators(select: SelectValue): boolean {
	return (select !== true) && Object.keys(select).some(key => key.startsWith('$'));
}

/** Whether two operator values are the same: by value through arrays and plain objects; any other instance only as itself. */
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

	return false;
}

/**
 * Two selects of one value: `true` if either selects it whole; else their keys merged. A list's operators, its `$`
 * keys, are kept: two selects giving one list different ones, or one giving it operators and the other selecting it
 * whole, are refused.
 */
export function mergeSelectValue(a: SelectValue, b: SelectValue, path = ''): SelectValue {
	if ((a === true) || (b === true)) {
		if (hasOperators(a) || hasOperators(b)) {
			throw new Error(`Cannot merge the selects of '${path}': one selects the list whole, the other with operators.`);
		}

		return true;
	}

	const merged: SelectObject = { ...a };

	for (const [key, value] of Object.entries(b)) {
		const existing = merged[key];

		if (existing === undefined) {
			merged[key] = value;
		} else if (key.startsWith('$')) {
			if (!isSameValue(existing, value)) {
				throw new Error(`Cannot merge the selects of '${path}': they give the list different ${key}.`);
			}
		} else {
			merged[key] = mergeSelectValue(existing, value, path ? `${path}.${key}` : key);
		}
	}

	return merged;
}
