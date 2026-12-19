import { deepStrictEqual, doesNotThrow, throws } from 'assert';
import { describe, it } from 'node:test';

import { mergeSelectValue, SelectObject } from './select-object.js';

/** A select of `lines` by `$filter` alone: a filter isn't select data, which `SelectObject` can't type. */
function filtered(filter: object): SelectObject {
	return { lines: { $filter: filter as SelectObject } };
}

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

	it('keeps the operators and the whole items of a list selected whole by one select, or by operators alone', () => {
		deepStrictEqual(mergeSelectValue({ lines: true }, { lines: { $filter: { done: true }, name: true } }), { lines: { $filter: { done: true } } });
		deepStrictEqual(mergeSelectValue({ lines: { $filter: { done: true } } }, { lines: true }), { lines: { $filter: { done: true } } });
		deepStrictEqual(mergeSelectValue({ lines: { $filter: { done: true } } }, { lines: { $filter: { done: true }, name: true } }), { lines: { $filter: { done: true } } });
	});

	it('takes dates as the same by their time, and ids as the same by their hex string', () => {
		class Id {
			constructor(private readonly hex: string) {}

			toHexString(): string {
				return this.hex;
			}
		}

		const id = (hex: string) => new Id(hex);

		deepStrictEqual(mergeSelectValue(filtered({ at: new Date(5) }), filtered({ at: new Date(5) })), filtered({ at: new Date(5) }));
		doesNotThrow(() => mergeSelectValue(filtered({ _id: id('a1') }), filtered({ _id: id('a1') })));
		throws(() => mergeSelectValue(filtered({ at: new Date(5) }), filtered({ at: new Date(6) })), /'lines'/);
		throws(() => mergeSelectValue(filtered({ _id: id('a1') }), filtered({ _id: id('b2') })), /'lines'/);
	});
});
