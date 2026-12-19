import { strict as assert } from 'assert';
import { describe, it } from 'node:test';
import { z } from 'zod';

import { type ListFilter, refineSchema } from './index.js';
import { type IsEqual } from './types.js';

type Condition<T> = T | { $in: T[] };

declare module './index.js' {
	interface ListFilterOf<TItem> { filter: TItem extends object ? { [K in keyof TItem]?: Condition<TItem[K]> } : Condition<TItem> }
}

describe('ListFilterOf', () => {
	it('types $filter as it is augmented with, by the item of the list', () => {
		const order = z.object({ lines: z.array(z.object({ name: z.string(), qty: z.number() })), tags: z.array(z.string()) });
		const isTyped: IsEqual<ListFilter<string>, Condition<string>> = true;

		// @ts-expect-error a condition of the wrong type
		refineSchema(order, { lines: { $filter: { qty: 'many' }, name: true } });
		// @ts-expect-error a field the item does not have
		refineSchema(order, { lines: { $filter: { colour: 'red' }, name: true } });

		assert.ok(refineSchema(order, { lines: { $filter: { qty: { $in: [1, 2] } }, name: true }, tags: { $filter: 'a' } }));
		assert.ok(isTyped);
	});
});
