import { strict as assert } from 'assert';
import { describe, it } from 'node:test';
import { z } from 'zod';

import { type ReadonlyExcept, type SelectOf } from './readonly-except.js';
import { type ListFilter, type RefinedValue, refineSchema } from './refine-schema.js';
import { type InferType, type ZodSelect } from './select.js';
import { type IsEqual } from './types.js';

class Code {
	constructor(readonly value: string) {}

	toString(): string {
		return this.value;
	}
}

const line = z.object({ name: z.string(), qty: z.number() });
const schema = z.object({
	arrRec: z.array(z.record(z.string(), z.number())),
	codes: z.array(z.instanceof(Code)),
	count: z.number(),
	dates: z.array(z.date()),
	flag: z.boolean(),
	fnRec: z.array(z.record(z.string(), z.custom<() => void>())),
	groups: z.array(z.object({ lines: z.array(line) })),
	lazyLines: z.lazy(() => z.array(line)),
	lines: z.array(line),
	listOrTitle: z.union([z.array(line), z.string()]),
	lists: z.array(z.array(line)),
	maybeLines: z.union([z.array(line), z.null()]),
	nested: z.object({ lines: z.array(line) }),
	nullableLines: z.array(line).nullable(),
	numbers: z.array(z.number()),
	optionalLines: z.array(line).optional(),
	owner: line,
	pair: z.tuple([z.string(), z.number()]),
	recItems: z.array(z.record(z.string(), line)),
	record: z.record(z.string(), line),
	rest: z.tuple([z.string()], z.number()),
	strings: z.array(z.string()),
	tasks: z.array(z.object({ name: z.string(), run: z.custom<() => void>() })),
	title: z.string(),
	twoLists: z.union([z.array(line), z.array(z.string())]),
	when: z.date()
});
const party = z.union([
	z.object({ kind: z.literal('a'), lines: z.array(line) }),
	z.object({ kind: z.literal('b'), lines: z.array(line) })
]);

type Schema = typeof schema;
type Value = z.output<Schema>;

describe('list operators, as types', () => {
	it('are accepted on every list: of objects, values, dates, instances and items with a function, wrapped, nested or in a variant', () => {
		const full: ZodSelect<Schema> = {
			arrRec: { k: true },
			codes: { $sort: { value: 1 } },
			dates: { $slice: [1, 2], $sort: -1 },
			groups: { lines: { $slice: 1, name: true } },
			lazyLines: { $filter: { name: 'a' }, $slice: 2 },
			lines: { $filter: { name: 'a' }, $slice: -2, $sort: { 'name': 1, 'qty': -1 }, name: true },
			maybeLines: { $slice: 1, name: true },
			nested: { lines: { $sort: { qty: -1 } } },
			nullableLines: { $slice: 1 },
			numbers: { $filter: 3, $sort: 1 },
			optionalLines: { $sort: { name: 1 }, qty: true },
			recItems: { k: { name: true } },
			strings: { $filter: 'a', $slice: 5, $sort: -1 },
			tasks: { $sort: -1 }
		};
		const simple: ZodSelect<Schema, true> = {
			arrRec: { k: true },
			codes: { $sort: { value: 1 } },
			dates: { $slice: [1, 2], $sort: -1 },
			groups: { lines: { $slice: 1, name: true } },
			lazyLines: { $filter: { name: 'a' }, $slice: 2 },
			lines: { $filter: { name: 'a' }, $slice: -2, $sort: { 'name': 1, 'qty': -1 }, name: true },
			maybeLines: { $slice: 1, name: true },
			nested: { lines: { $sort: { qty: -1 } } },
			nullableLines: { $slice: 1 },
			numbers: { $filter: 3, $sort: 1 },
			optionalLines: { $sort: { name: 1 }, qty: true },
			recItems: { k: { name: true } },
			strings: { $filter: 'a', $slice: 5, $sort: -1 },
			tasks: { $sort: -1 }
		};
		const plain: SelectOf<Value> = {
			arrRec: { k: true },
			codes: { $sort: { value: 1 } },
			dates: { $slice: [1, 2], $sort: -1 },
			groups: { lines: { $slice: 1, name: true } },
			lazyLines: { $filter: { name: 'a' }, $slice: 2 },
			lines: { $filter: { name: 'a' }, $slice: -2, $sort: { 'name': 1, 'qty': -1 }, name: true },
			maybeLines: { $slice: 1, name: true },
			nested: { lines: { $sort: { qty: -1 } } },
			nullableLines: { $slice: 1 },
			numbers: { $filter: 3, $sort: 1 },
			optionalLines: { $sort: { name: 1 }, qty: true },
			recItems: { k: { name: true } },
			strings: { $filter: 'a', $slice: 5, $sort: -1 },
			tasks: { $sort: -1 }
		};
		const variant: ZodSelect<typeof party, true> = { lines: { $slice: 1, name: true } };

		assert.ok(refineSchema(schema, {
			codes: { $sort: { value: 1 } },
			dates: { $slice: [1, 2], $sort: -1 },
			groups: { lines: { $slice: 1, name: true } },
			lazyLines: { $filter: { name: 'a' }, $slice: 2 },
			lines: { $filter: { name: 'a' }, $slice: -2, $sort: { 'name': 1, 'qty': -1 }, name: true },
			maybeLines: { $slice: 1, name: true },
			nested: { lines: { $sort: { qty: -1 } } },
			nullableLines: { $slice: 1 },
			numbers: { $filter: 3, $sort: 1 },
			optionalLines: { $sort: { name: 1 }, qty: true },
			strings: { $filter: 'a', $slice: 5, $sort: -1 },
			tasks: { $sort: -1 }
		}));
		assert.ok(refineSchema(party, { lines: { $slice: 1, name: true } }));
		assert.ok(full);
		assert.ok(simple);
		assert.ok(plain);
		assert.ok(variant);
	});

	it('are refused by ZodSelect<T> where no list is, and in a wrong shape', () => {
		// @ts-expect-error an object field
		assert.ok(((select: ZodSelect<Schema>) => select)({ owner: { $slice: 1 } }));
		// @ts-expect-error a string field
		assert.ok(((select: ZodSelect<Schema>) => select)({ title: { $slice: 1 } }));
		// @ts-expect-error a number field
		assert.ok(((select: ZodSelect<Schema>) => select)({ count: { $sort: 1 } }));
		// @ts-expect-error a date field
		assert.ok(((select: ZodSelect<Schema>) => select)({ when: { $slice: 1 } }));
		// @ts-expect-error a boolean field
		assert.ok(((select: ZodSelect<Schema>) => select)({ flag: { $slice: 1 } }));
		// @ts-expect-error the root
		assert.ok(((select: ZodSelect<Schema>) => select)({ $slice: 1 }));
		// @ts-expect-error a tuple
		assert.ok(((select: ZodSelect<Schema>) => select)({ pair: { $slice: 1 } }));
		// @ts-expect-error a tuple with a rest element
		assert.ok(((select: ZodSelect<Schema>) => select)({ rest: { $slice: 1 } }));
		// @ts-expect-error a list or a value
		assert.ok(((select: ZodSelect<Schema>) => select)({ listOrTitle: { $slice: 1 } }));
		// @ts-expect-error one list or another
		assert.ok(((select: ZodSelect<Schema>) => select)({ twoLists: { $slice: 1 } }));
		// @ts-expect-error a $slice not a number
		assert.ok(((select: ZodSelect<Schema>) => select)({ lines: { $slice: 'x' } }));
		// @ts-expect-error a $slice of three numbers
		assert.ok(((select: ZodSelect<Schema>) => select)({ strings: { $slice: [0, 1, 2] } }));
		// @ts-expect-error a $filter of a list of objects not conditions by field
		assert.ok(((select: ZodSelect<Schema>) => select)({ lines: { $filter: 'a' } }));
		// @ts-expect-error a $sort of values neither 1 nor -1
		assert.ok(((select: ZodSelect<Schema>) => select)({ strings: { $sort: 2 } }));
		// @ts-expect-error a $sort of paths neither 1 nor -1
		assert.ok(((select: ZodSelect<Schema>) => select)({ lines: { $sort: { name: 2 } } }));
		// @ts-expect-error a list of plain objects sorted as values
		assert.ok(((select: ZodSelect<Schema>) => select)({ lines: { $sort: 1 } }));
		// @ts-expect-error a list of strings sorted by paths
		assert.ok(((select: ZodSelect<Schema>) => select)({ strings: { $sort: { name: 1 } } }));
		// @ts-expect-error a field beside the operators of a list of values
		assert.ok(((select: ZodSelect<Schema>) => select)({ strings: { $slice: 1, name: true } }));
		// @ts-expect-error a misspelt operator
		assert.ok(((select: ZodSelect<Schema>) => select)({ lines: { $sorted: 1, name: true } }));
		// @ts-expect-error a misspelt field beside operators
		assert.ok(((select: ZodSelect<Schema>) => select)({ lines: { $slice: 1, nmae: true } }));
	});

	it('are refused by ZodSelect<T, true> where no list is, and in a wrong shape', () => {
		// @ts-expect-error an object field
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ owner: { $slice: 1 } }));
		// @ts-expect-error a string field
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ title: { $slice: 1 } }));
		// @ts-expect-error a number field
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ count: { $sort: 1 } }));
		// @ts-expect-error a date field
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ when: { $slice: 1 } }));
		// @ts-expect-error a boolean field
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ flag: { $slice: 1 } }));
		// @ts-expect-error the root
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ $slice: 1 }));
		// @ts-expect-error a tuple
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ pair: { $slice: 1 } }));
		// @ts-expect-error a tuple with a rest element
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ rest: { $slice: 1 } }));
		// @ts-expect-error a list or a value
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ listOrTitle: { $slice: 1 } }));
		// @ts-expect-error one list or another
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ twoLists: { $slice: 1 } }));
		// @ts-expect-error a $slice not a number
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ lines: { $slice: 'x' } }));
		// @ts-expect-error a $slice of three numbers
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ strings: { $slice: [0, 1, 2] } }));
		// @ts-expect-error a $filter of a list of objects not conditions by field
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ lines: { $filter: 'a' } }));
		// @ts-expect-error a $sort of values neither 1 nor -1
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ strings: { $sort: 2 } }));
		// @ts-expect-error a $sort of paths neither 1 nor -1
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ lines: { $sort: { name: 2 } } }));
		// @ts-expect-error a list of plain objects sorted as values
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ lines: { $sort: 1 } }));
		// @ts-expect-error a list of strings sorted by paths
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ strings: { $sort: { name: 1 } } }));
		// @ts-expect-error a field beside the operators of a list of values
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ strings: { $slice: 1, name: true } }));
		// @ts-expect-error a misspelt operator
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ lines: { $sorted: 1, name: true } }));
		// @ts-expect-error a misspelt field beside operators
		assert.ok(((select: ZodSelect<Schema, true>) => select)({ lines: { $slice: 1, nmae: true } }));
	});

	it('are refused by refineSchema where no list is, and in a wrong shape', () => {
		// @ts-expect-error an object field
		refineSchema(schema, { owner: { $slice: 1 } });
		// @ts-expect-error a string field
		refineSchema(schema, { title: { $slice: 1 } });
		// @ts-expect-error a number field
		refineSchema(schema, { count: { $sort: 1 } });
		// @ts-expect-error a date field
		refineSchema(schema, { when: { $slice: 1 } });
		// @ts-expect-error a boolean field
		refineSchema(schema, { flag: { $slice: 1 } });
		// @ts-expect-error the root
		refineSchema(schema, { $slice: 1 });
		// @ts-expect-error a tuple
		refineSchema(schema, { pair: { $slice: 1 } });
		// @ts-expect-error a tuple with a rest element
		refineSchema(schema, { rest: { $slice: 1 } });
		// @ts-expect-error a record
		refineSchema(schema, { record: { $slice: 1 } });
		// @ts-expect-error a list or a value
		refineSchema(schema, { listOrTitle: { $slice: 1 } });
		// @ts-expect-error one list or another
		refineSchema(schema, { twoLists: { $slice: 1 } });
		// @ts-expect-error a $slice not a number
		refineSchema(schema, { lines: { $slice: 'x' } });
		// @ts-expect-error a $slice of three numbers
		refineSchema(schema, { strings: { $slice: [0, 1, 2] } });
		// @ts-expect-error a $filter of a list of objects not conditions by field
		refineSchema(schema, { lines: { $filter: 'a' } });
		// @ts-expect-error a $sort of values neither 1 nor -1
		refineSchema(schema, { strings: { $sort: 2 } });
		// @ts-expect-error a $sort of paths neither 1 nor -1
		refineSchema(schema, { lines: { $sort: { name: 2 } } });
		// @ts-expect-error a list of plain objects sorted as values
		refineSchema(schema, { lines: { $sort: 1 } });
		// @ts-expect-error a list of strings sorted by paths
		refineSchema(schema, { strings: { $sort: { name: 1 } } });
		// @ts-expect-error a field beside the operators of a list of values
		refineSchema(schema, { strings: { $slice: 1, name: true } });
		// @ts-expect-error a misspelt operator
		refineSchema(schema, { lines: { $sorted: 1, name: true } });
		// @ts-expect-error a misspelt field beside operators
		refineSchema(schema, { lines: { $slice: 1, nmae: true } });
	});

	it('are refused by SelectOf where no list is, and in a wrong shape', () => {
		// @ts-expect-error an object field
		assert.ok(((select: SelectOf<Value>) => select)({ owner: { $slice: 1 } }));
		// @ts-expect-error a string field
		assert.ok(((select: SelectOf<Value>) => select)({ title: { $slice: 1 } }));
		// @ts-expect-error a number field
		assert.ok(((select: SelectOf<Value>) => select)({ count: { $sort: 1 } }));
		// @ts-expect-error a date field
		assert.ok(((select: SelectOf<Value>) => select)({ when: { $slice: 1 } }));
		// @ts-expect-error a boolean field
		assert.ok(((select: SelectOf<Value>) => select)({ flag: { $slice: 1 } }));
		// @ts-expect-error the root
		assert.ok(((select: SelectOf<Value>) => select)({ $slice: 1 }));
		// @ts-expect-error a tuple
		assert.ok(((select: SelectOf<Value>) => select)({ pair: { $slice: 1 } }));
		// @ts-expect-error a tuple with a rest element
		assert.ok(((select: SelectOf<Value>) => select)({ rest: { $slice: 1 } }));
		// @ts-expect-error a record
		assert.ok(((select: SelectOf<Value>) => select)({ record: { $slice: 1 } }));
		// @ts-expect-error a list or a value
		assert.ok(((select: SelectOf<Value>) => select)({ listOrTitle: { $slice: 1 } }));
		// @ts-expect-error one list or another
		assert.ok(((select: SelectOf<Value>) => select)({ twoLists: { $slice: 1 } }));
		// @ts-expect-error a $slice not a number
		assert.ok(((select: SelectOf<Value>) => select)({ lines: { $slice: 'x' } }));
		// @ts-expect-error a $slice of three numbers
		assert.ok(((select: SelectOf<Value>) => select)({ strings: { $slice: [0, 1, 2] } }));
		// @ts-expect-error a $filter of a list of objects not conditions by field
		assert.ok(((select: SelectOf<Value>) => select)({ lines: { $filter: 'a' } }));
		// @ts-expect-error a $sort of values neither 1 nor -1
		assert.ok(((select: SelectOf<Value>) => select)({ strings: { $sort: 2 } }));
		// @ts-expect-error a $sort of paths neither 1 nor -1
		assert.ok(((select: SelectOf<Value>) => select)({ lines: { $sort: { name: 2 } } }));
		// @ts-expect-error a list of plain objects sorted as values
		assert.ok(((select: SelectOf<Value>) => select)({ lines: { $sort: 1 } }));
		// @ts-expect-error a list of strings sorted by paths
		assert.ok(((select: SelectOf<Value>) => select)({ strings: { $sort: { name: 1 } } }));
		// @ts-expect-error a field beside the operators of a list of values
		assert.ok(((select: SelectOf<Value>) => select)({ strings: { $slice: 1, name: true } }));
		// @ts-expect-error a misspelt operator
		assert.ok(((select: SelectOf<Value>) => select)({ lines: { $sorted: 1, name: true } }));
		// @ts-expect-error a misspelt field beside operators
		assert.ok(((select: SelectOf<Value>) => select)({ lines: { $slice: 1, nmae: true } }));
		// @ts-expect-error a field beside the operators of a list of lists
		assert.ok(((select: SelectOf<Value>) => select)({ lists: { $slice: 1, name: true } }));
		// @ts-expect-error a list of lists sorted by paths
		assert.ok(((select: SelectOf<Value>) => select)({ lists: { $sort: { name: 1 } } }));
	});

	it('are taken by SelectOf on a list of lists alone, or its items\' fields alone', () => {
		assert.ok(((select: SelectOf<Value>) => select)({ lists: { $slice: 1, $sort: -1 } }));
		assert.ok(((select: SelectOf<Value>) => select)({ lists: { name: true } }));
	});

	it('are no key of a list\'s items to read or write', () => {
		type RecordItem = ReadonlyExcept<Value['recItems'], { $slice: 1 }>[number];
		const isNoKey: IsEqual<keyof { [K in keyof RecordItem as string extends K ? never : K]: 0 }, never> = true;
		const write = (item: ReadonlyExcept<Value['fnRec'], { $filter: true }>[number]) => {
			// @ts-expect-error $filter is no key of the items written
			item.$filter = () => undefined;
		};

		assert.ok(isNoKey);
		assert.ok(write);
	});

	it('read a list as the items the fields beside them pick, or whole alone, as an array with no $ key', () => {
		const isPicked: IsEqual<
			InferType<Schema, { lines: { $filter: { name: 'a' }, $slice: 2, $sort: { qty: -1 }, name: true } }>,
			InferType<Schema, { lines: { name: true } }>
		> = true;
		const isWhole: IsEqual<InferType<Schema, { lines: { $slice: 2 }, strings: { $sort: 1 } }>, InferType<Schema, { lines: true, strings: true }>> = true;
		const isWholeBesideFalse: IsEqual<InferType<Schema, { lines: { $slice: 2, name: false } }>, InferType<Schema, { lines: true }>> = true;
		const isRefined: IsEqual<RefinedValue<Value, { groups: { lines: { $slice: 1, qty: true } } }>, RefinedValue<Value, { groups: { lines: { qty: true } } }>> = true;
		const isArray: IsEqual<InferType<Schema, { lines: { $slice: 2, name: true } }>, { lines: { name: string }[] }> = true;

		assert.ok(isPicked);
		assert.ok(isWhole);
		assert.ok(isWholeBesideFalse);
		assert.ok(isRefined);
		assert.ok(isArray);
	});

	it('type $filter, unaugmented, as conditions by field for objects and any value for values', () => {
		const isObjectFilter: IsEqual<ListFilter<{ a: string }>, Record<string, unknown>> = true;
		const isValueFilter: IsEqual<ListFilter<string>, unknown> = true;

		assert.ok(isObjectFilter);
		assert.ok(isValueFilter);
	});
});
