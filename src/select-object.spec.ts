import { deepStrictEqual } from 'assert';
import { describe, it } from 'node:test';

import { mergeSelectValue, SelectObject } from './select-object.js';

describe('mergeSelectValue()', () => {
	it('keeps a "__proto__" key of a select parsed from JSON as its own key', () => {
		const parsed: SelectObject = JSON.parse('{"__proto__":{"a":true}}');
		const merged = mergeSelectValue(parsed, { b: true });

		deepStrictEqual(Object.keys(merged), ['__proto__', 'b']);
	});
});
