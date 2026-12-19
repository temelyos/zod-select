import { strict as assert, deepStrictEqual, throws } from 'assert';
import { describe, it } from 'node:test';
import { z, ZodError } from 'zod';

import { type ExactRefineSchema, type ListFilter, type RefinedValue, refineSchema, type RefineSchema, refineSchemaUnchecked } from './refine-schema.js';
import { type InferType, type ZodSelect } from './select.js';
import { type IsEqual } from './types.js';

describe('.refineSchema()', () => {
	it('should retain required fields', () => {
		const userSchema = z.object({
			age: z.number().optional(),
			firstName: z.string(),
			lastName: z.string()
		});

		const refinedSchema = refineSchema(userSchema, {
			firstName: true,
			lastName: true
		});

		const parsedData = refinedSchema.parse({
			firstName: 'John',
			lastName: 'Doe'
		});

		assert.equal(parsedData.firstName, 'John');
		assert.equal(parsedData.lastName, 'Doe');
	});

	it('should handle optional fields', () => {
		const userSchema = z.object({
			age: z.number().optional(),
			firstName: z.string(),
			lastName: z.string()
		});

		const refinedSchema = refineSchema(userSchema, {
			age: true
		});

		const parsedData = refinedSchema.parse({ age: 25 });
		assert.equal(parsedData.age, 25);

		const parsedWithoutAge = refinedSchema.parse({});
		assert.equal(parsedWithoutAge.age, undefined);
	});

	it('should handle nullable fields', () => {
		const roleSchema = z.object({
			name: z.string()
		});

		const userSchema = z.object({
			firstName: z.string(),
			role: roleSchema.nullable()
		});

		const refinedSchema = refineSchema(userSchema, {
			role: true
		});

		const parsedWithNullRole = refinedSchema.parse({
			firstName: 'Alice',
			role: null
		});

		assert.equal(parsedWithNullRole.role, null);
	});

	it('should handle both optional and nullable fields', () => {
		const roleSchema = z.object({
			name: z.string()
		});

		const userSchema = z.object({
			firstName: z.string(),
			role: roleSchema.nullable().optional()
		});

		const refinedSchema = refineSchema(userSchema, {
			role: {
				name: true
			}
		});

		const parsedWithRole = refinedSchema.parse({
			firstName: 'Alice',
			role: { name: 'Admin' }
		});
		assert.deepStrictEqual(parsedWithRole.role, { name: 'Admin' });

		const parsedWithNullRole = refinedSchema.parse({
			firstName: 'Alice',
			role: null
		});
		assert.strictEqual(parsedWithNullRole.role, null);

		const parsedWithoutRole = refinedSchema.parse({ firstName: 'Alice' });
		assert.strictEqual(parsedWithoutRole.role, undefined);
	});

	it('should apply custom schema transformations', () => {
		const roleSchema = z.object({
			name: z.string()
		});

		const userSchema = z.object({
			firstName: z.string(),
			role: roleSchema
		});

		const refinedSchema = refineSchema(userSchema, {
			role: schema => (schema as typeof roleSchema).extend({ permissions: z.array(z.string()) })
		});

		const parsedData = refinedSchema.parse({
			firstName: 'Bob',
			role: { name: 'User', permissions: ['read', 'write'] }
		});

		assert.deepEqual(parsedData.role, {
			name: 'User',
			permissions: ['read', 'write']
		});
	});

	it('should handle nested arrays', () => {
		const roleSchema = z.object({
			level: z.number(),
			title: z.string()
		});

		const userSchema = z.object({
			age: z.number().optional(),
			firstName: z.string(),
			lastName: z.string(),
			nestedArray: z.array(z.object({ name: z.string(), value: z.number() })).optional().nullable(),
			role: roleSchema.nullable().optional(),
			tags: z.array(z.string()).optional()
		});

		const refinedSchema = refineSchema(userSchema, {
			nestedArray: {
				name: true
			}
		});

		const parsedData = refinedSchema.parse({
			firstName: 'Alice',
			lastName: 'Smith',
			nestedArray: [{ name: 'Feature1', value: 10 }, { name: 'Feature2', value: 20 }]
		});

		assert.deepStrictEqual(parsedData.nestedArray, [{ name: 'Feature1' }, { name: 'Feature2' }]);

		// Test optional array
		const parsedWithoutNestedArray = refinedSchema.parse({
			firstName: 'Alice',
			lastName: 'Smith'
		});
		assert.equal(parsedWithoutNestedArray.nestedArray, undefined);
	});

	it('keeps an array under a default, a catch or a lazy an array of the picked fields', () => {
		const line = z.object({ id: z.string(), secret: z.string() });
		const order = z.object({
			caught: z.array(line).catch([]),
			defaulted: z.array(line).default([]),
			lazy: z.lazy(() => z.array(line))
		});

		const refined = refineSchema(order, { caught: { id: true }, defaulted: { id: true }, lazy: { id: true } });
		const lines = [{ id: 'a', secret: 's' }];

		deepStrictEqual(refined.parse({ caught: lines, defaulted: lines, lazy: lines }), { caught: [{ id: 'a' }], defaulted: [{ id: 'a' }], lazy: [{ id: 'a' }] });
		assert.ok(refined.shape.defaulted instanceof z.ZodArray);
		assert.ok(refined.shape.caught instanceof z.ZodArray);
	});

	it('refuses a field the schema does not have as a type error, at any depth and beside valid ones', () => {
		const user = z.object({ name: z.string(), roles: z.array(z.object({ title: z.string() })).optional() });
		const party = z.union([z.object({ kind: z.literal('entity'), name: z.string() }), z.object({ kind: z.literal('user'), username: z.string() })]);

		// @ts-expect-error a misspelt field beside a valid one
		refineSchema(user, { name: true, nmae: true });
		// @ts-expect-error a misspelt field inside an array of objects
		refineSchema(user, { roles: { titel: true } });
		// @ts-expect-error a field no option of the union has
		refineSchema(party, { email: true, kind: true });

		// A field of one option is a field of the union.
		assert.ok(refineSchema(party, { kind: true, username: true }));
	});

	it('exports the exact shape it takes and the value it picks, as types', () => {
		const user = z.object({ name: z.string(), roles: z.array(z.object({ level: z.number(), title: z.string() })).optional() });
		interface Shape { roles: { title: true } }

		const shape: ExactRefineSchema<typeof user, Shape> = { roles: { title: true } };
		// @ts-expect-error a misspelt field is not part of the exact shape
		const misspelt: ExactRefineSchema<typeof user, { nmae: true }> = { nmae: true };
		void misspelt;

		const value: RefinedValue<z.output<typeof user>, Shape> = refineSchema(user, shape).parse({ name: 'n', roles: [{ level: 1, title: 't' }] });
		const picked: { roles?: { title: string }[] } = value;
		deepStrictEqual(picked, { roles: [{ title: 't' }] });
	});

	it('takes a shape built generically through refineSchemaUnchecked', () => {
		function refineBy<T extends z.ZodObject>(schema: T, shape: RefineSchema<T, false>) {
			return refineSchemaUnchecked(schema, shape);
		}

		deepStrictEqual(refineBy(z.object({ age: z.number(), name: z.string() }), { name: true }).parse({ age: 3, name: 'n' }), { name: 'n' });
	});

	it('types the refined object as stripping the fields it was not given', () => {
		const refined = refineSchema(z.object({ age: z.number(), name: z.string() }), { name: true });
		const strips: typeof refined extends z.ZodObject<z.ZodRawShape, infer TConfig> ? TConfig : never = {} as z.core.$strip;
		void strips;

		deepStrictEqual(refined.parse({ age: 3, name: 'n' }), { name: 'n' });
	});

	it('should handle custom fields', () => {
		interface Address {
			city: string,
			state: string,
			street: string
		}

		const userSchema = z.object({
			address: z.custom<Address>().optional(),
			firstName: z.string(),
			lastName: z.string()
		});

		const refinedSchema = refineSchema(userSchema, {
			address: true
		});

		const parsedData = refinedSchema.parse({
			address: {
				city: 'Austin',
				state: 'TX',
				street: '123 Main Street'
			},
			firstName: 'Alice',
			lastName: 'Smith'
		});

		assert.deepStrictEqual(
			parsedData,
			{
				address: {
					city: 'Austin',
					state: 'TX',
					street: '123 Main Street'
				}
			}
		);
	});

	it('should support unions of objects', () => {
		const person = z.object({
			firstName: z.string(),
			lastName: z.string()
		});

		const address = z.object({
			address: z.string(),
			city: z.string()
		});

		const schema = refineSchema(z.union([person, address]), {
			address: true,
			firstName: true
		});

		let parseResult = schema.parse({
			address: '123 Main Street',
			firstName: 'Jerry',
			lastName: 'Springer'
		});

		deepStrictEqual(parseResult, { firstName: 'Jerry' });

		parseResult = schema.parse({
			address: '123 Main Street',
			city: 'Austin'
		});

		deepStrictEqual(parseResult, { address: '123 Main Street' });
	});

	it('should error if none of the types are matched', () => {
		const person = z.object({
			firstName: z.string(),
			lastName: z.string()
		});

		const address = z.object({
			address: z.string(),
			city: z.string()
		});

		const schema = refineSchema(z.union([person, address]), {
			address: true,
			firstName: true
		});

		throws(() => {
			schema.parse({
				lastName: 'Springer'
			});
		}, (err) => {
			if (!(err instanceof ZodError) || err.issues[0]!.code !== 'invalid_union') {
				return false;
			}

			return true;
		});
	});

	it('should exclude fields specified as false in the shape', () => {
		const schema = z.object({
			firstName: z.string(),
			lastName: z.string()
		});

		const refined = refineSchema(schema, {
			firstName: true,
			lastName: false
		});

		// lastName was specified as false — it should be excluded from the refined schema
		const result = refined.parse({ firstName: 'Alice', lastName: 'Smith' });

		assert.deepStrictEqual(result, { firstName: 'Alice' });
	});

	it('should support unions of objects and simple types', () => {
		const person = z.object({
			firstName: z.string(),
			lastName: z.string()
		});

		const schema = refineSchema(z.union([person, z.string()]), {
			firstName: true
		});

		let parseResult = schema.parse({
			firstName: 'Jerry',
			lastName: 'Springer'
		});

		deepStrictEqual(parseResult, { firstName: 'Jerry' });

		parseResult = schema.parse('123 Main Street');

		deepStrictEqual(parseResult, '123 Main Street');
	});

	it('should accept selecting a subfield of a union member with an optional array-of-objects field', () => {
		// Regression test for a bug in `UnionFieldType` (refine-schema.ts).
		//
		// `UnionFieldType` chose a union member field's refine shape with
		// `z.infer<T> extends Array<infer U>` but, unlike `RefineType`, it did not
		// strip `| undefined` first. For an OPTIONAL array-of-objects member
		// (`field: Obj.array().optional()`), `z.infer<T>` is `Obj[] | undefined`,
		// which is NOT assignable to `Array<infer U>`, so the field's refine shape
		// collapsed to `RefineObject<Obj[]>` (the array's own keys) instead of
		// `RefineObject<Obj>`. The runtime was unaffected, so this only broke the
		// type-check (`tsc`), not `tsx --test`.
		const accessLevel = z.object({
			_id: z.string(),
			name: z.string()
		});

		const organizationInvitation = z.object({
			accessLevels: accessLevel.array().optional(),
			organizationId: z.string(),
			type: z.literal('organization')
		});

		const platformInvitation = z.object({
			accessLevels: accessLevel.array().optional(),
			type: z.literal('platform')
		});

		const invitation = z.discriminatedUnion('type', [organizationInvitation, platformInvitation]);

		// Type-level assertion: drilling into a subfield of the optional array
		// member is a valid select and MUST be assignable to the refine shape.
		// With the bug present, this `satisfies` fails to compile.
		const select = {
			accessLevels: { name: true },
			type: true
		} satisfies RefineSchema<typeof invitation, false>;

		const refined = refineSchema(invitation, select);

		const parsed = refined.parse({
			accessLevels: [{ name: 'Admin' }],
			type: 'organization'
		});

		assert.equal(parsed.type, 'organization');
		assert.deepEqual(parsed.accessLevels, [{ name: 'Admin' }]);
	});

	it('allows selecting a nested subfield of a declared looseObject field', () => {
		// Regression test for `RefineObject` collapsing a `z.looseObject`'s declared fields.
		//
		// A `z.looseObject` carries a catchall index signature (`[k: string]: unknown`).
		// `RefineObject` maps over `keyof T`, and when `T` has an index signature `keyof T`
		// collapses to `string | number`, so every declared field's value type came from the
		// catchall (`unknown` -> scalar `boolean`). Declared fields could be marked `true` but
		// could NOT be drilled into. The runtime was unaffected, so this only broke the
		// type-check (`tsc`), not `tsx --test`.
		const personName = z.object({
			first: z.string().optional(),
			last: z.string().optional()
		});

		const user = z.looseObject({
			_id: z.string(),
			name: personName.optional(),
			username: z.string()
		});

		const root = z.object({
			invitedBy: user
		});

		// Type-level assertion: drilling into `invitedBy.name.first` is valid and MUST be
		// assignable to the refine shape. With the bug present this `satisfies` fails to
		// compile because `invitedBy`'s declared fields collapse to an index signature with
		// `boolean` values.
		const select = {
			invitedBy: { name: { first: true } }
		} satisfies RefineSchema<typeof root, false>;

		const refined = refineSchema(root, select);

		const parsed = refined.parse({
			invitedBy: { name: { first: 'Alice' } }
		});

		assert.equal(parsed.invitedBy.name?.first, 'Alice');
	});

	it('keeps every option of a small enum in the refined type (control)', () => {
		const stage = z.enum(['one', 'two', 'three']);
		const project = z.object({ name: z.string(), stage });

		const refined = refineSchema(project, { stage: true });

		// Type-level assertion: every option must remain assignable to the refined type.
		const selected: z.infer<typeof refined>[] = [
			{ stage: 'one' },
			{ stage: 'two' },
			{ stage: 'three' }
		];

		deepStrictEqual(selected.map(s => refined.parse(s).stage), stage.options);
	});

	it('keeps every option of an enum wider than nine options in the refined type', () => {
		// Regression test for `TuplifyUnion` (refine-schema.ts) truncating wide enums.
		//
		// `TuplifyUnion` spends one recursion level per union member and stops at its
		// depth cap, so an enum field refined with `true` silently dropped every option
		// past nine from the refined TYPE — and which options vanished varied with
		// TypeScript's internal union ordering. Fixed by the ZodLiteral shortcut in
		// `Zodify`. The runtime was unaffected, so this only broke the type-check
		// (`tsc`), not `tsx --test`.
		const stage = z.enum([
			'draft', 'interviewing', 'interview-complete',
			'previewing', 'preview-review',
			'plan-review', 'plan-approved', 'local',
			'spec-review', 'spec-approved',
			'implementing', 'module-ready'
		]);

		const project = z.object({ name: z.string(), stage });

		const refined = refineSchema(project, { stage: true });

		// Type-level assertion: each of the twelve options must remain assignable to
		// the refined type. With the bug present, three of these assignments fail TS2322.
		const selected: z.infer<typeof refined>[] = [
			{ stage: 'draft' },
			{ stage: 'interviewing' },
			{ stage: 'interview-complete' },
			{ stage: 'previewing' },
			{ stage: 'preview-review' },
			{ stage: 'plan-review' },
			{ stage: 'plan-approved' },
			{ stage: 'local' },
			{ stage: 'spec-review' },
			{ stage: 'spec-approved' },
			{ stage: 'implementing' },
			{ stage: 'module-ready' }
		];

		deepStrictEqual(selected.map(s => refined.parse(s).stage), stage.options);
	});
});

describe('.refineSchema() literal and unknown field types', () => {
	// Regression tests for `Zodify` (refine-schema.ts) when a schema's fields are listed
	// (e.g. via `buildSelectObject`) instead of selected whole. Before the fix a numeric
	// literal union widened to `number` and a required `z.unknown()` field became
	// optional, so the selected type no longer fit the source type. Runtime was
	// unaffected; these assignments fail the type-check (`tsc`).
	const question = z.object({
		answer: z.object({ value: z.unknown() }),
		flag: z.literal(true),
		note: z.unknown().optional(),
		scale: z.union([z.literal(5), z.literal(10)]),
		steps: z.literal([3, 7]),
		value: z.unknown()
	});

	const survey = z.object({
		name: z.string(),
		pages: z.array(z.object({ questions: z.array(question) }))
	});

	type Question = z.infer<typeof question>;

	it('keeps a numeric literal union instead of widening it to number', () => {
		const refined = refineSchema(survey, { pages: { questions: { scale: true, steps: true } } });
		type Selected = z.infer<typeof refined>['pages'][number]['questions'][number];

		// With the bug these resolve to `number`, so the source type can't take them.
		const scale: Question['scale'] = ({} as Selected).scale;
		const steps: Question['steps'] = ({} as Selected).steps;
		void scale;
		void steps;

		const parsed = refined.parse({ pages: [{ questions: [{ scale: 10, steps: 3 }] }] });
		assert.equal(parsed.pages[0]?.questions[0]?.scale, 10);
		throws(() => refined.parse({ pages: [{ questions: [{ scale: 7, steps: 3 }] }] }), ZodError);
	});

	it('keeps a boolean literal instead of widening it to boolean', () => {
		const refined = refineSchema(survey, { pages: { questions: { flag: true } } });

		type Selected = z.infer<typeof refined>['pages'][number]['questions'][number];

		const isFlag: Question['flag'] = ({} as Selected).flag;
		void isFlag;

		throws(() => refined.parse({ pages: [{ questions: [{ flag: false }] }] }), ZodError);
	});

	it('keeps a required unknown field required', () => {
		const refined = refineSchema(survey, { pages: { questions: { answer: true, note: true, value: true } } });

		// With the bug `value` became an optional key; `note` must stay optional.
		const selected: z.infer<typeof refined>['pages'][number]['questions'][number] = { answer: { value: 1 }, value: 'x' };
		const questions: Pick<Question, 'answer' | 'note' | 'value'>[] = [selected];

		deepStrictEqual(refined.parse({ pages: [{ questions }] }).pages[0]?.questions, questions);
	});
});

describe('.refineSchema() through other wrappers', () => {
	const address = () => z.object({ city: z.string(), secret: z.string() });
	const input = { addr: { city: 'Austin', secret: 's' } };

	it('should pick within a readonly object', () => {
		const schema = z.object({ addr: address().readonly() });
		const refined = refineSchema(schema, { addr: { city: true } });

		deepStrictEqual(refined.parse(input), { addr: { city: 'Austin' } });
		assert.ok(Object.isFrozen(refined.parse(input).addr));

		const isTyped: IsEqual<z.output<typeof refined>, { addr: { city: string } }> = true;
		assert.ok(isTyped);
	});

	it('should pick within a readonly array of objects', () => {
		const schema = z.object({ addr: z.array(address()).readonly() });
		const refined = refineSchema(schema, { addr: { city: true } });

		deepStrictEqual(refined.parse({ addr: [input.addr] }), { addr: [{ city: 'Austin' }] });
	});

	it('should pick within a prefault object', () => {
		const schema = z.object({ addr: address().prefault({ city: 'x', secret: 'y' }) });
		const refined = refineSchema(schema, { addr: { city: true } });

		deepStrictEqual(refined.parse(input), { addr: { city: 'Austin' } });
	});

	it('should pick within a nonoptional object', () => {
		const schema = z.object({ addr: address().optional().nonoptional() });
		const refined = refineSchema(schema, { addr: { city: true } });

		deepStrictEqual(refined.parse(input), { addr: { city: 'Austin' } });
		throws(() => refined.parse({}), ZodError);
	});

	it('should pick within the output of a pipe into an object', () => {
		const schema = z.object({ addr: z.preprocess(value => value, address()) });
		const refined = refineSchema(schema, { addr: { city: true } });

		deepStrictEqual(refined.parse(input), { addr: { city: 'Austin' } });
	});

	it('should refuse to pick within a transformed object, rather than return all of it', () => {
		const schema = z.object({ addr: address().transform(value => value) });

		throws(() => refineSchema(schema, { addr: { city: true } }), /transform/);
	});

	it('should keep a transformed plain variant of a refined union', () => {
		const schema = z.union([z.object({ a: z.string(), b: z.string() }), z.string().transform(value => value.length)]);
		const refined = refineSchemaUnchecked(schema, { a: true });

		deepStrictEqual(refined.parse({ a: 'x', b: 'y' }), { a: 'x' });
		assert.equal(refined.parse('abc'), 3);
	});
});

describe('.refineSchemaUnchecked() with inherited key names', () => {
	it('should skip keys only found on the object prototype', () => {
		const schema = z.object({ a: z.string() });
		const shape = { a: true, constructor: true, hasOwnProperty: true, toString: true } as unknown as RefineSchema<typeof schema, false>;
		const refined = refineSchemaUnchecked(schema, shape);

		deepStrictEqual(Object.keys(refined.shape), ['a']);
		deepStrictEqual(refined.parse({ a: 'x' }), { a: 'x' });
	});
});

describe('list operators in a select', () => {
	const order = z.object({
		lines: z.array(z.object({ name: z.string(), price: z.number(), sku: z.string() })).optional(),
		note: z.string(),
		owner: z.object({ name: z.string() }),
		tags: z.array(z.string())
	});

	it('takes $filter, $sort and $slice beside the fields of an object list, and reads the list as the picked items', () => {
		const refined = refineSchema(order, { lines: { $filter: { name: 'a' }, $slice: [0, 2], $sort: { 'name': 1, 'price': -1 }, name: true } });
		const lines = [{ name: 'a', price: 1, sku: 's' }];
		const isTyped: IsEqual<z.output<typeof refined>, { lines?: undefined | { name: string }[] }> = true;

		deepStrictEqual(refined.parse({ lines, note: 'n', owner: { name: 'o' }, tags: [] }), { lines: [{ name: 'a' }] });
		assert.ok(isTyped);
	});

	it('takes the operators alone on a list of values, and reads the list whole', () => {
		const refined = refineSchema(order, { tags: { $filter: 'a', $slice: -3, $sort: -1 } });
		const isTyped: IsEqual<z.output<typeof refined>, { tags: string[] }> = true;

		deepStrictEqual(refined.parse({ lines: [], note: 'n', owner: { name: 'o' }, tags: ['a', 'b'] }), { tags: ['a', 'b'] });
		assert.ok(isTyped);
	});

	it('reads the items of an object list whole when the operators come alone', () => {
		const refined = refineSchema(order, { lines: { $filter: { name: 'a' }, $slice: 1 } });
		const lines = [{ name: 'a', price: 1, sku: 's' }];
		const isTyped: IsEqual<z.output<typeof refined>, { lines?: undefined | { name: string, price: number, sku: string }[] }> = true;

		deepStrictEqual(refined.parse({ lines, note: 'n', owner: { name: 'o' }, tags: [] }), { lines });
		assert.ok(isTyped);
	});

	it('takes the operators alone on a list of dates, as values', () => {
		const refined = refineSchema(z.object({ dates: z.array(z.date()) }), { dates: { $slice: 1, $sort: -1 } });
		const isTyped: IsEqual<z.output<typeof refined>, { dates: Date[] }> = true;

		assert.ok(isTyped);
	});

	it('refuses an operator on a field that is not a list, a misspelt operator and a misspelt field beside operators', () => {
		// @ts-expect-error an operator on an object
		refineSchema(order, { owner: { $slice: 1, name: true } });
		// @ts-expect-error an operator on a value
		refineSchema(order, { note: { $slice: 1 } });
		// @ts-expect-error a misspelt operator
		refineSchema(order, { lines: { $silce: 1, name: true } });
		// @ts-expect-error a misspelt field beside operators
		refineSchema(order, { lines: { $slice: 1, nmae: true } });
		// @ts-expect-error a $sort of a list of values is an order, not fields
		refineSchema(order, { tags: { $sort: { name: 1 } } });
		// @ts-expect-error a $slice is a count or a [skip, count]
		refineSchema(order, { tags: { $slice: [0, 1, 2] } });

		const shape: ExactRefineSchema<typeof order, { lines: { $slice: 1, name: true } }> = { lines: { $slice: 1, name: true } };
		assert.ok(shape);
	});

	it('types a list of class instances, and a list of lists, as a list of values', () => {
		class Id {
			constructor(private readonly hex: string) {}

			toHexString(): string {
				return this.hex;
			}
		}

		class Code {
			constructor(readonly value: string) {}

			toString(): string {
				return this.value;
			}
		}

		const schema = z.object({
			codes: z.array(z.instanceof(Code)),
			ids: z.array(z.instanceof(Id)),
			nested: z.array(z.array(z.object({ name: z.string() })))
		});

		assert.ok(refineSchema(schema, { codes: { $filter: { $in: [] }, $slice: 5, $sort: 1 }, ids: { $sort: 1 }, nested: { $slice: 1, $sort: -1 } }));
		assert.ok(refineSchema(schema, { codes: { $sort: { value: 1 } } }));
		// @ts-expect-error a list of instances is sorted as values
		refineSchema(schema, { ids: { $sort: { hex: 1 } } });
		// @ts-expect-error no field beside the operators of a list of lists
		refineSchema(schema, { nested: { $slice: 1, name: true } });
	});

	it('takes the operators on a recursive list', () => {
		interface Node { children: Node[], name: string }
		const node: z.ZodType<Node> = z.object({ children: z.lazy(() => z.array(node)), name: z.string() });

		assert.ok(refineSchema(node, { children: { $slice: 1, children: { $sort: { name: 1 }, name: true }, name: true } }));
		// @ts-expect-error a misspelt field in a recursive list
		refineSchema(node, { children: { $slice: 1, nmae: true } });
	});

	it('takes the operators on a list that may be null', () => {
		const schema = z.object({ maybe: z.array(z.object({ name: z.string() })).nullable() });
		const refined = refineSchema(schema, { maybe: { $slice: 1, name: true } });
		const isTyped: IsEqual<z.output<typeof refined>, { maybe: null | { name: string }[] }> = true;

		assert.ok(isTyped);
	});

	it('selects within items holding a function, and sorts them either way', () => {
		const schema = z.object({ tasks: z.array(z.object({ name: z.string(), run: z.custom<() => void>() })) });
		const refined = refineSchema(schema, { tasks: { name: true } });
		const select: ZodSelect<typeof schema, true> = { tasks: { $sort: { name: 1 } } };
		const sorted: ZodSelect<typeof schema, true> = { tasks: { $sort: -1 } };
		const isTyped: IsEqual<z.output<typeof refined>, { tasks: { name: string }[] }> = true;
		const isInferred: IsEqual<InferType<typeof schema, { tasks: { name: true } }>, { tasks: { name: string }[] }> = true;

		assert.ok(select);
		assert.ok(sorted);
		assert.ok(isTyped);
		assert.ok(isInferred);
	});

	it('refuses the operators on a tuple, on a field that is one list or another or a list or an object, and by fields on a list of any', () => {
		const line = z.object({ a: z.string() });
		const schema = z.object({
			anys: z.array(z.any()),
			either: z.union([z.array(line), z.array(z.object({ b: z.string() }))]),
			listOrObject: z.union([z.array(line), line]),
			pair: z.tuple([z.string(), z.number()]),
			rest: z.tuple([z.string()], z.number())
		});

		assert.ok(refineSchema(schema, { anys: { $sort: 1 } }));
		// @ts-expect-error a tuple
		refineSchema(schema, { pair: { $slice: 1 } });
		// @ts-expect-error a tuple with a rest element
		refineSchema(schema, { rest: { $slice: 1 } });
		// @ts-expect-error one list or another
		refineSchema(schema, { either: { $slice: 1 } });
		// @ts-expect-error a list or an object
		refineSchema(schema, { listOrObject: { $slice: 1 } });
		// @ts-expect-error a list of any is sorted as values
		refineSchema(schema, { anys: { $sort: { a: 1 } } });
	});

	it('reads a $sort key of an object, not a list, as its field', () => {
		const schema = z.object({ o: z.object({ $sort: z.number(), secret: z.string() }) });

		deepStrictEqual(refineSchema(schema, { o: { $sort: true } }).parse({ o: { $sort: 1, secret: 's' } }), { o: { $sort: 1 } });
	});

	it('types $filter, unaugmented, as conditions by field for objects and any value for values', () => {
		const isObjectFilter: IsEqual<ListFilter<{ a: string }>, Record<string, unknown>> = true;
		const isValueFilter: IsEqual<ListFilter<string>, unknown> = true;

		assert.ok(isObjectFilter);
		assert.ok(isValueFilter);
	});

	it('reads a $-named field of an item as a field, not an operator', () => {
		const schema = z.object({ items: z.array(z.object({ $type: z.string(), name: z.string() })) });

		deepStrictEqual(refineSchema(schema, { items: { $type: true } }).parse({ items: [{ $type: 't', name: 'n' }] }), { items: [{ $type: 't' }] });
	});
});
