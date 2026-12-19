import { deepStrictEqual, throws } from 'assert';
import { describe, it } from 'node:test';

import { mergeSelectValue } from './select-object.js';

describe('mergeSelectValue()', () => {
	it('refuses, naming the list, two selects giving one list different operators', () => {
		throws(() => mergeSelectValue({ order: { lines: { $filter: { done: true }, name: true } } }, { order: { lines: { $filter: { open: true }, sku: true } } }), /'order\.lines'/);
		throws(() => mergeSelectValue({ lines: { $filter: { at: { on: true } } } }, { lines: { $filter: { at: { off: true } } } }), /'lines'/);
	});

	it('merges the fields of a list given the same operators, or operators by one of the selects', () => {
		const filter = { done: true, kind: { open: true } } as const;

		deepStrictEqual(mergeSelectValue({ lines: { $filter: filter, name: true } }, { lines: { $filter: { done: true, kind: { open: true } }, sku: true } }), { lines: { $filter: filter, name: true, sku: true } });
		deepStrictEqual(mergeSelectValue({ lines: { name: true } }, { lines: { $filter: filter, sku: true } }), { lines: { $filter: filter, name: true, sku: true } });
		deepStrictEqual(mergeSelectValue({ lines: { $filter: filter, name: true } }, { lines: { sku: true } }), { lines: { $filter: filter, name: true, sku: true } });
	});

	it('refuses a list selected whole by one select and with operators by the other', () => {
		throws(() => mergeSelectValue({ lines: true }, { lines: { $filter: { done: true } } }), /'lines'/);
		throws(() => mergeSelectValue({ lines: { $filter: { done: true } } }, { lines: true }), /'lines'/);
	});
});
