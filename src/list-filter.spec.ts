import { strict as assert } from 'assert';
import { describe, it } from 'node:test';

import { type ListFilter } from './index.js';
import { type IsEqual } from './types.js';

describe('ListFilter', () => {
	it('types $filter, unaugmented, as conditions by field for objects and any value for values', () => {
		const isObjectFilter: IsEqual<ListFilter<{ a: string }>, Record<string, unknown>> = true;
		const isValueFilter: IsEqual<ListFilter<string>, unknown> = true;

		assert.ok(isObjectFilter);
		assert.ok(isValueFilter);
	});
});
