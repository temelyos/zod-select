import { strict as assert } from 'assert';
import { describe, it } from 'node:test';
import { z, ZodType } from 'zod';

import { buildSelectObject } from './build-select-object.js';
import { refineSchema } from './refine-schema.js';
import { InferMergedType, InferType, ZodSelect } from './select.js';
import { IsEqual, RequiredKeys } from './types.js';

const internalService = z.object({
	name: z.string(),
	type: z.literal('internal')
}).strict();

const externalService = z.object({
	iconUrl: z.string().optional(),
	name: z.string(),
	type: z.literal('external')
}).strict();

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const serviceType = z.union([internalService, externalService]);

describe('InferMergedType', () => {
	it('should resolve to z.infer<T> when used in a generic function with TSelect = undefined', () => {
		function getServices<TSelect extends undefined | ZodSelect<typeof serviceType, true> = undefined>(
			options: { select?: TSelect }
		): Record<string, InferMergedType<typeof serviceType, TSelect>> {
			void options;
			return {} as any;
		}

		// When called without select, TSelect defaults to undefined
		// InferMergedType<typeof Service, undefined> should resolve to z.infer<typeof Service>
		const services = getServices({});
		const service = Object.values(services)[0];

		// This is a compile-time test: the assertion below must type-check (all
		// union members have `name: string`). The impl returns `{}`, so guard the
		// dereference — the block never runs but TS still checks it.
		if (service) {
			const name: string = service.name;
			void name;
		}
	});

	it('should resolve to projected type when used in a generic function with a select', () => {
		function getServices<TSelect extends undefined | ZodSelect<typeof serviceType, true> = undefined>(
			options: { select?: TSelect }
		): Record<string, InferMergedType<typeof serviceType, TSelect>> {
			void options;
			return {} as any;
		}

		// When called with a select, the return type should be the projected type
		const services = getServices({ select: { name: true } });
		const service = Object.values(services)[0];

		// This is a compile-time test: the assertion below must type-check (name
		// was selected). The impl returns `{}`, so guard the dereference — the
		// block never runs but TS still checks it.
		if (service) {
			const name: string = service.name;
			void name;
		}
	});
});

describe('a field whose value is a union of objects', () => {
	const channel = z.object({ _id: z.string(), key: z.string(), name: z.string() });
	const effect = z.discriminatedUnion('kind', [
		z.object({ channel, kind: z.literal('route') }),
		z.object({ field: z.string(), kind: z.literal('require') })
	]);
	const policy = z.object({
		_id: z.string(),
		effect,
		effects: z.array(effect).optional(),
		name: z.union([z.string(), z.object({ en: z.string() })])
	});

	it('accepts a nested select into the variants, and refines each variant by it', () => {
		const select = { effect: { channel: { _id: true, name: true }, field: true, kind: true } } as const satisfies ZodSelect<typeof policy, true>;
		const parsed = refineSchema(policy, select).parse({ effect: { channel: { _id: 'c1', key: 'rpo', name: 'RPO' }, kind: 'route' } });

		assert.deepEqual(parsed, { effect: { channel: { _id: 'c1', name: 'RPO' }, kind: 'route' } });
	});

	it('types the result variant by variant, so checking the kind narrows to what that variant selected', () => {
		const select = { effect: { channel: { _id: true, name: true }, field: true, kind: true } } as const;
		const isTyped: IsEqual<
			InferType<typeof policy, typeof select>['effect'],
			{ channel: { _id: string, name: string }, kind: 'route' } | { field: string, kind: 'require' }
		> = true;

		assert.ok(isTyped);
		assert.deepEqual(refineSchema(policy, select).parse({ effect: { field: 'rationale', kind: 'require' } }), { effect: { field: 'rationale', kind: 'require' } });
	});

	it('does the same for an array of such a union', () => {
		const select = { effects: { channel: { name: true }, kind: true } } as const satisfies ZodSelect<typeof policy, true>;
		const isTyped: IsEqual<
			InferType<typeof policy, typeof select>['effects'],
			({ channel: { name: string }, kind: 'route' } | { kind: 'require' })[] | undefined
		> = true;
		const effects = [{ channel: { _id: 'c1', key: 'rpo', name: 'RPO' }, kind: 'route' }, { field: 'rationale', kind: 'require' }];

		assert.ok(isTyped);
		assert.deepEqual(refineSchema(policy, select).parse({ effects }), { effects: [{ channel: { name: 'RPO' }, kind: 'route' }, { kind: 'require' }] });
	});

	it('accepts the select buildSelectObject builds for it', () => {
		const select: ZodSelect<typeof policy, true> = buildSelectObject(policy);

		assert.deepEqual(select, {
			_id: true,
			effect: { channel: { _id: true, key: true, name: true }, field: true, kind: true },
			effects: { channel: { _id: true, key: true, name: true }, field: true, kind: true },
			name: true
		});
	});

	it('accepts a nested select into the object variants of a union with a plain one, as a join read as its record is', () => {
		const select = { name: { en: true } } as const satisfies ZodSelect<typeof policy, true>;
		const isTyped: IsEqual<InferType<typeof policy, typeof select>['name'], { en: string }> = true;

		assert.ok(isTyped);
		assert.deepEqual(refineSchema(policy, select).parse({ name: { en: 'Software' } }), { name: { en: 'Software' } });
	});

	it('accepts the select a screen builds by declaring a joined id as its record', () => {
		const file = z.object({ _id: z.string(), filename: z.string() });
		const attachment = z.object({ file: z.union([file, z.string()]), title: z.string().optional() });
		const stored = z.object({ attachments: z.array(attachment).optional() });
		const read = z.object({ attachments: z.array(attachment.extend({ file })).optional() });
		const select: ZodSelect<typeof stored, true> = buildSelectObject(read);
		const isTyped: IsEqual<
			InferType<typeof stored, { attachments: { file: { _id: true, filename: true }, title: true } }>['attachments'],
			undefined | { file: { _id: string, filename: string }, title?: string }[]
		> = true;

		assert.ok(isTyped);
		assert.deepEqual(select, { attachments: { file: { _id: true, filename: true }, title: true } });
		assert.deepEqual(refineSchema(stored, select).parse({ attachments: [{ file: { _id: 'f1', filename: 'a.pdf' } }] }), { attachments: [{ file: { _id: 'f1', filename: 'a.pdf' } }] });
	});
});
describe('InferMergedType with a tuple', () => {
	it('keeps a field optional on both sides optional', () => {
		const order = z.strictObject({
			_id: z.string(),
			closedAt: z.date().optional(),
			lines: z.array(z.strictObject({ note: z.string(), sku: z.string() })).optional(),
			route: z.strictObject({ _id: z.string(), key: z.string(), name: z.string() }).optional()
		});
		const orderPart = z.strictObject({
			closedAt: z.date().optional(),
			lines: z.array(z.strictObject({ sku: z.string() })).optional(),
			route: z.strictObject({ _id: z.string() }).optional()
		});
		type Merged = InferMergedType<typeof order, [typeof orderPart, { _id: true, closedAt: true, lines: { note: true }, route: { _id: true, key: true } }]>;

		const isMerged: IsEqual<
			{ [K in keyof Merged]: Merged[K] },
			{ _id: string, closedAt?: Date | undefined, lines?: undefined | { note: string, sku: string }[], route?: undefined | { _id: string, key: string } }
		> = true;
		assert.ok(isMerged);
	});

	it('makes a field required that one side has required', () => {
		const order = z.strictObject({ _id: z.string(), closedAt: z.date().optional() });
		const partial = order.partial({ _id: true });
		type Merged = InferMergedType<typeof order, [typeof partial, { _id: true }]>;
		const isRequired: IsEqual<RequiredKeys<Merged>, '_id'> = true;

		assert.ok(isRequired);
	});
});

describe('InferType with a schema select', () => {
	const evidenceType = z.strictObject({ _id: z.string(), name: z.string() });
	const entry = z.strictObject({ at: z.date(), evidence: z.strictObject({ note: z.string(), type: evidenceType }) });
	const stored = z.strictObject({
		_id: z.string(),
		count: z.number(),
		log: z.array(entry),
		note: z.string().nullable(),
		profile: z.strictObject({ name: z.string(), ssn: z.string() }),
		secret: z.string()
	});
	// The model a reader finds: what field access may hide is optional
	const found = z.strictObject({
		_id: z.string(),
		count: z.number().default(0),
		log: z.array(entry.extend({ evidence: entry.shape.evidence.optional() })),
		note: z.string().nullable(),
		profile: z.strictObject({ name: z.string(), ssn: z.string().optional() }).readonly(),
		secret: z.string().optional()
	});

	it('keeps a field optional that the model has optional, though the select has it required', () => {
		const select = z.strictObject({ _id: z.string(), secret: z.string() });
		const isTyped: IsEqual<InferType<typeof found, typeof select>, { _id: string, secret?: string | undefined }> = true;

		assert.ok(isTyped);
	});

	it('does so within a nested object', () => {
		const select = z.strictObject({ profile: stored.shape.profile });
		const isTyped: IsEqual<InferType<typeof found, typeof select>['profile'], { name: string, ssn?: string | undefined }> = true;

		assert.ok(isTyped);
	});

	it('does so within the elements of an array', () => {
		const select = z.strictObject({ log: stored.shape.log });
		const isTyped: IsEqual<
			InferType<typeof found, typeof select>['log'],
			{ at: Date, evidence?: undefined | { note: string, type: { _id: string, name: string } } }[]
		> = true;

		assert.ok(isTyped);
	});

	it('does so for a select refined from a stricter schema', () => {
		const select = refineSchema(stored, { log: { evidence: { type: { _id: true } } } });
		const isTyped: IsEqual<InferType<typeof found, typeof select>, { log: { evidence?: undefined | { type: { _id: string } } }[] }> = true;

		assert.ok(isTyped);
	});

	it('keeps required what the model has required, a default and a nullable included', () => {
		const select = z.strictObject({ _id: z.string(), count: z.number(), note: z.string().nullable() });
		const isTyped: IsEqual<InferType<typeof found, typeof select>, { _id: string, count: number, note: null | string }> = true;

		assert.ok(isTyped);
	});

	it('keeps optional what the select has optional, and a field the model lacks as the select has it', () => {
		const select = z.strictObject({ _id: z.string().optional(), score: z.number() });
		const isTyped: IsEqual<InferType<typeof found, typeof select>, { _id?: string | undefined, score: number }> = true;

		assert.ok(isTyped);
	});

	it('does so past any depth', () => {
		const level = <T extends z.ZodType>(inner: T) => z.strictObject({ items: z.array(inner) });
		const deep = <T extends z.ZodType>(leaf: T) => level(level(level(level(level(level(leaf))))));
		const model = deep(z.strictObject({ id: z.string(), secret: z.string().optional() }));
		const select = deep(z.strictObject({ id: z.string(), secret: z.string() }));
		type Leaf = InferType<typeof model, typeof select>['items'][number]['items'][number]['items'][number]['items'][number]['items'][number]['items'][number];
		const isTyped: IsEqual<Leaf, { id: string, secret?: string | undefined }> = true;

		assert.ok(isTyped);
	});

	it('does so through a recursive schema', () => {
		interface FoundCategory { children: FoundCategory[], name: string, note?: string }
		interface StoredCategory { children: StoredCategory[], name: string, note: string }
		const foundCategory: z.ZodType<FoundCategory> = z.lazy(() => z.strictObject({ children: z.array(foundCategory), name: z.string(), note: z.string().optional() }));
		const storedCategory: z.ZodType<StoredCategory> = z.lazy(() => z.strictObject({ children: z.array(storedCategory), name: z.string(), note: z.string() }));
		type Deep = InferType<typeof foundCategory, typeof storedCategory>['children'][number]['children'][number]['children'][number]['children'][number]['children'][number]['children'][number];
		const isNoteOptional: IsEqual<Pick<Deep, 'name' | 'note'>, { name: string, note?: string | undefined }> = true;

		assert.ok(isNoteOptional);
	});

	it('does so within the elements of a tuple, a rest element included', () => {
		const item = z.strictObject({ id: z.string(), secret: z.string().optional() });
		const storedItem = z.strictObject({ id: z.string(), secret: z.string() });
		const model = z.strictObject({ pair: z.tuple([item, z.string()]), rest: z.tuple([z.string()], item) });
		const select = z.strictObject({ pair: z.tuple([storedItem, z.string()]), rest: z.tuple([z.string()], storedItem) });
		interface Item { id: string, secret?: string | undefined }
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { pair: [Item, string], rest: [string, ...Item[]] }> = true;

		assert.ok(isTyped);
	});

	it('makes optional a field only an index signature of the model holds, a declared one kept', () => {
		const label = z.strictObject({ label: z.string() });
		const model = z.strictObject({ tags: z.record(z.string(), label) });
		const select = z.strictObject({ tags: z.strictObject({ urgent: label }) });
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { tags: { urgent?: undefined | { label: string } } }> = true;
		const loose = z.strictObject({ user: z.looseObject({ _id: z.string() }) });
		const looseSelect = z.strictObject({ user: z.strictObject({ _id: z.string(), name: z.string() }) });
		const isLooseTyped: IsEqual<InferType<typeof loose, typeof looseSelect>, { user: { _id: string, name?: string | undefined } }> = true;
		const isLooseItself: IsEqual<InferType<typeof loose, typeof loose>, z.infer<typeof loose>> = true;

		assert.ok(isTyped);
		assert.ok(isLooseTyped);
		assert.ok(isLooseItself);
	});

	it('makes optional a field a model variant the select could be read from lacks', () => {
		const model = z.strictObject({ value: z.union([z.strictObject({ kind: z.literal('a'), x: z.string() }), z.strictObject({ kind: z.literal('b') })]) });
		const select = z.strictObject({ value: z.strictObject({ x: z.string() }) });
		const discriminated = z.strictObject({ value: z.strictObject({ kind: z.literal('a'), x: z.string() }) });
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { value: { x?: string | undefined } }> = true;
		const isDiscriminated: IsEqual<InferType<typeof model, typeof discriminated>, { value: { kind: 'a', x: string } }> = true;

		assert.ok(isTyped);
		assert.ok(isDiscriminated);
	});

	it('pairs a select variant with the model variants that have the keys it requires, when no discriminant tells', () => {
		const oauth = z.strictObject({ accountName: z.string().optional(), service: z.string(), sub: z.string() });
		const password = z.strictObject({ hash: z.string(), lockedUntil: z.date().optional() });
		const model = z.strictObject({ authorizations: z.array(z.union([oauth, password.partial({ hash: true })])) });
		const select = z.strictObject({ authorizations: z.array(z.union([oauth, password])) });
		type Authorization = { accountName?: string | undefined, service: string, sub: string } | { hash?: string | undefined, lockedUntil?: Date | undefined };
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { authorizations: Authorization[] }> = true;

		assert.ok(isTyped);
	});

	it('keeps undefined that the model allows, an optional nullable and a required field included', () => {
		const model = z.strictObject({ maybe: z.custom<string | undefined>(), note: z.string().nullable().optional() });
		const select = z.strictObject({ maybe: z.string(), note: z.string().nullable() });
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { maybe: string | undefined, note?: null | string | undefined }> = true;

		assert.ok(isTyped);
	});

	it('keeps a branded value and a class instance whole, one without methods included', () => {
		class Money {
			constructor(readonly amount: number) {}

			format(): string {
				return this.amount.toFixed(2);
			}
		}
		class Box {
			#tag = 1;
			readonly id: string = '';

			get tag(): number {
				return this.#tag;
			}
		}
		const model = z.strictObject({ box: z.strictObject({ id: z.string().optional() }), id: z.string(), price: z.strictObject({ amount: z.number().optional() }) });
		const select = z.strictObject({ box: z.instanceof(Box), id: z.string().brand<'Id'>(), price: z.instanceof(Money) });
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { box: Box, id: string & z.BRAND<'Id'>, price: Money }> = true;

		assert.ok(isTyped);
	});

	it('merges with an object select, the field kept optional', () => {
		const select = z.strictObject({ secret: z.string() });
		type Merged = InferMergedType<typeof found, [typeof select, { _id: true }]>;
		const isTyped: IsEqual<{ [K in keyof Merged]: Merged[K] }, { _id: string, secret?: string | undefined }> = true;

		assert.ok(isTyped);
	});

	it('reads an any field of the select as it is and still walks its siblings, and keeps undefined an unknown model field allows', () => {
		const model = z.strictObject({ data: z.unknown(), meta: z.any(), note: z.any(), secret: z.string().optional() });
		const select = z.strictObject({ data: z.string(), meta: z.any(), note: z.string(), secret: z.string() });
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { data: string | undefined, meta: any, note: string, secret?: string | undefined }> = true;

		assert.ok(isTyped);
	});

	it('keeps a usable result in generic code, read over the constraints', () => {
		function read<T extends ZodType<{ _id: string }>, U extends ZodSelect<T> & ZodType<{ _id: string }>>(row: InferType<T, U>, merged: InferMergedType<T, U>): string[] {
			const typed: { _id: string } = row;

			return [row._id, typed._id, merged._id];
		}

		assert.deepEqual(read<typeof found, z.ZodObject<{ _id: z.ZodString }>>({ _id: 'a' }, { _id: 'b' }), ['a', 'a', 'b']);
	});

	it('walks the values of a map and a set', () => {
		const item = z.strictObject({ id: z.string(), secret: z.string().optional() });
		const storedItem = z.strictObject({ id: z.string(), secret: z.string() });
		const model = z.strictObject({ byId: z.map(z.string(), item), items: z.set(item) });
		const select = z.strictObject({ byId: z.map(z.string(), storedItem), items: z.set(storedItem) });
		interface Item { id: string, secret?: string | undefined }
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { byId: Map<string, Item>, items: Set<Item> }> = true;

		assert.ok(isTyped);
	});

	it('makes optional a field only a template-literal or number index signature holds', () => {
		const model = z.strictObject({ codes: z.record(z.number(), z.string()), headers: z.record(z.templateLiteral(['x-', z.string()]), z.string()) });
		const select = z.strictObject({ codes: z.strictObject({ 404: z.string() }), headers: z.strictObject({ 'x-trace': z.string() }) });
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { codes: { 404?: string | undefined }, headers: { 'x-trace'?: string | undefined } }> = true;

		assert.ok(isTyped);
	});

	it('walks the values of an index signature in the select', () => {
		const model = z.strictObject({ tags: z.record(z.string(), z.strictObject({ label: z.string().optional() })) });
		const select = z.strictObject({ tags: z.record(z.string(), z.strictObject({ label: z.string() })) });
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { tags: Record<string, { label?: string | undefined }> }> = true;

		assert.ok(isTyped);
	});

	it('makes optional a tuple element the model may not have, and reads a rest element over the model\'s rest', () => {
		const item = z.strictObject({ id: z.string(), secret: z.string().optional() });
		const storedItem = z.strictObject({ id: z.string(), secret: z.string() });
		const model = z.strictObject({ pair: z.tuple([z.string(), z.string().optional()]), rest: z.tuple([item], storedItem) });
		const select = z.strictObject({ pair: z.tuple([z.string(), z.string()]).readonly(), rest: z.tuple([storedItem], storedItem) });
		interface Item { id: string, secret?: string | undefined }
		interface StoredItem { id: string, secret: string }
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { pair: readonly [string, (string | undefined)?], rest: [Item, ...StoredItem[]] }> = true;
		const either = z.strictObject({ pair: z.union([z.tuple([z.string()]), z.tuple([z.string(), z.string()])]) });
		const isEitherTyped: IsEqual<InferType<typeof either, z.ZodObject<{ pair: z.ZodTuple<[z.ZodString, z.ZodString], null> }>>, { pair: [string, string?] }> = true;

		assert.ok(isTyped);
		assert.ok(isEitherTyped);
	});

	it('keeps a readonly select array readonly', () => {
		const select = z.strictObject({ log: stored.shape.log.readonly() });
		const isTyped: IsEqual<
			InferType<typeof found, typeof select>['log'],
			readonly { at: Date, evidence?: undefined | { note: string, type: { _id: string, name: string } } }[]
		> = true;

		assert.ok(isTyped);
	});

	it('reads a select variant no model variant can be the read of over every variant', () => {
		const model = z.strictObject({ value: z.union([z.strictObject({ kind: z.literal('a'), x: z.string().optional() }), z.strictObject({ kind: z.literal('b'), x: z.string() })]) });
		const select = z.strictObject({ value: z.strictObject({ kind: z.literal('c'), x: z.string() }) });
		const isTyped: IsEqual<InferType<typeof model, typeof select>, { value: { kind: 'c', x?: string | undefined } }> = true;

		assert.ok(isTyped);
	});

	it('reads the model itself as the model', () => {
		const isTyped: IsEqual<InferType<typeof found, typeof found>, z.infer<typeof found>> = true;

		assert.ok(isTyped);
	});

	it('pairs a union select variant by variant with the model variants its discriminant allows', () => {
		const channel = z.strictObject({ _id: z.string(), name: z.string() });
		const storedEffect = z.discriminatedUnion('kind', [
			z.strictObject({ channel, kind: z.literal('route') }),
			z.strictObject({ field: z.string(), kind: z.literal('require') })
		]);
		const foundEffect = z.discriminatedUnion('kind', [
			z.strictObject({ channel: channel.optional(), kind: z.literal('route') }),
			z.strictObject({ field: z.string(), kind: z.literal('require') })
		]);
		const policy = z.strictObject({ effect: foundEffect, effects: z.array(foundEffect).optional() });
		const select = z.strictObject({ effect: storedEffect, effects: z.array(storedEffect) });
		type Effect = { channel?: undefined | { _id: string, name: string }, kind: 'route' } | { field: string, kind: 'require' };
		const isTyped: IsEqual<InferType<typeof policy, typeof select>, { effect: Effect, effects?: Effect[] | undefined }> = true;
		const isUnionTyped: IsEqual<InferType<typeof foundEffect, typeof storedEffect>, Effect> = true;

		assert.ok(isTyped);
		assert.ok(isUnionTyped);
	});

	it('leaves an object select as it was', () => {
		const isTyped: IsEqual<
			InferType<typeof found, { _id: true, log: { evidence: { type: { _id: true } } }, secret: true }>,
			{ _id: string, log: { evidence?: undefined | { type: { _id: string } } }[], secret?: string | undefined }
		> = true;

		assert.ok(isTyped);
	});
});

describe('a select with list operators', () => {
	const line = z.object({ name: z.string(), sku: z.string() });
	const order = z.object({ lines: z.array(line), tags: z.array(z.string()) });
	const party = z.union([
		z.object({ kind: z.literal('entity'), lines: z.array(line) }),
		z.object({ kind: z.literal('user'), tags: z.array(z.string()) })
	]);

	it('reads a list as the items it picks, the operators left out, and merged with another select', () => {
		const sliced = { lines: { $slice: 2, $sort: { name: -1 }, name: true }, tags: { $slice: [1, 2] } } as const satisfies ZodSelect<typeof order>;
		const isTyped: IsEqual<InferType<typeof order, typeof sliced>, { lines: { name: string }[], tags: string[] }> = true;
		const isMerged: IsEqual<
			InferMergedType<typeof order, [typeof sliced, { lines: { $slice: 2, $sort: { name: -1 }, sku: true } }]>,
			{ lines: { name: string, sku: string }[], tags: string[] }
		> = true;

		assert.ok(isTyped);
		assert.ok(isMerged);
	});

	it('takes the operators on a list of a union schema as a list of its own does', () => {
		const dated = z.union([
			z.object({ dates: z.array(z.date()), kind: z.literal('a'), pair: z.tuple([z.string(), z.string()]) }),
			z.object({ kind: z.literal('b') })
		]);
		const select: ZodSelect<typeof dated, true> = { dates: { $sort: -1 } };

		// @ts-expect-error a tuple
		const tuple: ZodSelect<typeof dated, true> = { pair: { $slice: 1 } };
		// @ts-expect-error a list of dates is sorted as values
		const sorted: ZodSelect<typeof dated, true> = { dates: { $sort: { a: 1 } } };

		assert.ok(select);
		assert.ok(tuple);
		assert.ok(sorted);
	});

	it('reads the README\'s select as the items it picks', () => {
		const schema = z.object({
			orders: z.array(z.object({ number: z.string(), status: z.string(), total: z.number() })),
			tags: z.array(z.string())
		});
		const select = {
			orders: { $filter: { status: 'open' }, $slice: [0, 10], $sort: { total: -1 }, number: true },
			tags: { $slice: 5, $sort: 1 }
		} as const satisfies ZodSelect<typeof schema>;
		const isTyped: IsEqual<InferType<typeof schema, typeof select>, { orders: { number: string }[], tags: string[] }> = true;

		assert.ok(isTyped);
	});

	it('takes the operators on a list of a union schema and in a select as data', () => {
		const select: ZodSelect<typeof party, true> = { lines: { $filter: { name: 'a' }, name: true }, tags: { $sort: 1 } };

		assert.ok(select);
	});
});
