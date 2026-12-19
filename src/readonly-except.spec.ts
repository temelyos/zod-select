import { strict as assert } from 'assert';
import { describe, it } from 'node:test';
import { z } from 'zod';

import { DeepReadonly, isPathSelected, ReadonlyExcept, readonlyExcept, ReadonlyPathError, selectsOverlap } from './readonly-except.js';
import { ZodSelect } from './select.js';
import { IsEqual } from './types.js';

interface Address { city: string, country: string, location?: { lat: number, lng: number } }

interface Customer {
	address: Address,
	billing?: Address,
	createdAt: Date,
	lines: Line[],
	name: string,
	notes?: string,
	tags: string[]
}

interface Line { amount: number, item: string }

const SIGNED_UP_AT = Date.UTC(2020, 0, 1);

const stored: Customer = {
	address: { city: 'Lyon', country: 'FR' },
	createdAt: new Date(SIGNED_UP_AT),
	lines: [{ amount: 300, item: 'Soup' }, { amount: 600, item: 'Cake' }],
	name: 'Acme',
	tags: ['vendor']
};

const geocoded = { lat: 45.76, lng: 4.84 };

function customer(): Customer {
	return structuredClone(stored);
}

function refused(path: string) {
	return (error: unknown) => error instanceof ReadonlyPathError && error.path === path;
}

describe('selectsOverlap()', () => {
	it('should find a key both select, whole or by keys within it', () => {
		assert.equal(selectsOverlap({ tags: true }, { tags: true }), true);
		assert.equal(selectsOverlap({ address: true }, { address: { country: true } }), true);
		assert.equal(selectsOverlap({ address: { country: true } }, { address: true }), true);
		assert.equal(selectsOverlap({ address: { country: true } }, { address: { country: true, location: true } }), true);
	});

	it('should find no overlap between keys that differ, at any depth', () => {
		assert.equal(selectsOverlap({ tags: true }, { name: true }), false);
		assert.equal(selectsOverlap({ address: { location: true } }, { address: { country: true } }), false);
	});

	it('should take a select of the whole value as overlapping any select that selects something', () => {
		assert.equal(selectsOverlap(true, { name: true }), true);
		assert.equal(selectsOverlap({ address: { city: true } }, true), true);
		assert.equal(selectsOverlap(true, true), true);
	});

	it('should take a select of nothing as overlapping nothing: an empty one, or one of keys selected false', () => {
		assert.equal(selectsOverlap({}, true), false);
		assert.equal(selectsOverlap(true, { address: {} }), false);
		assert.equal(selectsOverlap({ address: {} }, { address: true }), false);
		assert.equal(selectsOverlap({ tags: false }, { tags: true }), false);
		assert.equal(selectsOverlap(false, true), false);
	});

	it('should read only a select\'s own keys, so a key named as an Object.prototype member is a key like any other', () => {
		assert.equal(selectsOverlap({ constructor: { name: true } }, {}), false);
		assert.equal(selectsOverlap({ constructor: { name: true } }, { team: true }), false);
		assert.equal(selectsOverlap({ constructor: { name: true } }, { constructor: true }), true);
	});

	it('should read a list\'s operators alone, or beside fields selected false or not at all, as its items whole, and beside fields as adding nothing', () => {
		assert.equal(selectsOverlap({ lines: { $slice: 5 } }, { lines: true }), true);
		assert.equal(selectsOverlap({ lines: { $filter: { amount: 5 } } }, { lines: { item: true } }), true);
		assert.equal(selectsOverlap({ lines: { $filter: { amount: 5 }, item: true } }, { lines: { $filter: { amount: 5 }, note: true } }), false);
		assert.equal(selectsOverlap({ lines: { $slice: 5, note: false } }, { lines: { item: true } }), true);
		assert.equal(selectsOverlap({ lines: { item: true } }, { lines: { $slice: 5, note: undefined } }), true);
	});

	it('should take a simple ZodSelect of a schema with lists, operators and all', () => {
		const schema = z.object({ name: z.string(), orders: z.array(z.object({ number: z.string() })), tags: z.array(z.string()) });
		const select: ZodSelect<typeof schema, true> = { orders: { $filter: { number: 'a' }, $slice: 5 }, tags: { $sort: 1 } };
		const value: z.output<typeof schema> = { name: 'n', orders: [{ number: 'a' }], tags: [] };

		assert.equal(selectsOverlap(select, { name: true }), false);
		assert.equal(isPathSelected(select, 'orders.0.number'), false);
		assert.throws(() => Reflect.set(readonlyExcept(value, select).orders[0]!, 'number', 'b'), refused('orders.0.number'));
	});
});

describe('isPathSelected()', () => {
	it('should take a path at or below a key selected whole', () => {
		assert.equal(isPathSelected({ address: true }, 'address'), true);
		assert.equal(isPathSelected({ address: true }, 'address.location.lat'), true);
		assert.equal(isPathSelected({ address: { location: true } }, 'address.location'), true);
		assert.equal(isPathSelected(true, 'name'), true);
	});

	it('should refuse a path above what is selected, beside it, or selected false', () => {
		assert.equal(isPathSelected({ address: { location: true } }, 'address'), false);
		assert.equal(isPathSelected({ address: { location: true } }, 'address.city'), false);
		assert.equal(isPathSelected({ address: true }, 'name'), false);
		assert.equal(isPathSelected({ address: false }, 'address'), false);
		assert.equal(isPathSelected(false, 'name'), false);
	});

	it('should skip an array\'s index and positional segments, as a select of an array selects each element', () => {
		assert.equal(isPathSelected({ lines: { amount: true } }, 'lines.0.amount'), true);
		assert.equal(isPathSelected({ lines: { amount: true } }, 'lines.$.amount'), true);
		assert.equal(isPathSelected({ lines: { amount: true } }, 'lines.$[].amount'), true);
		assert.equal(isPathSelected({ lines: { amount: true } }, 'lines.$[line].amount'), true);
		assert.equal(isPathSelected({ lines: { amount: true } }, 'lines.0.item'), false);
		assert.equal(isPathSelected({ lines: { amount: true } }, 'lines'), false);
	});

	it('should read a segment the select names as its key, though it looks like an index', () => {
		assert.equal(isPathSelected({ byYear: { 2024: true } }, 'byYear.2024'), true);
		assert.equal(isPathSelected({ byYear: { 2024: true } }, 'byYear.2025'), false);
	});

	it('should read only a select\'s own keys', () => {
		assert.equal(isPathSelected({ address: true }, '__proto__.__proto__.x'), false);
		assert.equal(isPathSelected({ address: true }, 'constructor.name'), false);
	});

	it('should read a $-named key other than a list\'s operators as a key', () => {
		assert.equal(isPathSelected({ $type: true }, '$type'), true);
		assert.equal(selectsOverlap({ $type: true }, { $type: true }), true);
	});

	it('should read a list\'s operators as granting nothing: alone they select nothing, beside fields they are skipped', () => {
		assert.equal(isPathSelected({ lines: { $filter: { amount: 5 } } }, 'lines.0.amount'), false);
		assert.equal(isPathSelected({ lines: { $slice: 5 } }, 'lines.$[].amount'), false);
		assert.equal(isPathSelected({ profile: { $sort: 1 } }, 'profile.name'), false);
		assert.equal(isPathSelected({ lines: { $filter: { amount: true }, item: true } }, 'lines.$filter.amount'), false);
		assert.equal(isPathSelected({ lines: { $filter: { amount: 5 }, item: true } }, 'lines.0.item'), true);
		assert.equal(isPathSelected({ o: { $sort: true } }, 'o.secret'), false);
		assert.equal(isPathSelected({ address: { $slice: 5 } }, 'address.city'), false);
	});
});

describe('readonlyExcept()', () => {
	it('should grant no write through a list\'s operators, alone or set after the view', () => {
		const value = { lines: [{ a: 1 }, { a: 2 }], m: [[1], [2]] };
		const select: { lines: { $slice?: 1, a?: false } } = { lines: { a: false } };
		const view = readonlyExcept(value, select);

		assert.throws(() => Reflect.set(readonlyExcept(value, { lines: { $slice: 1 } }).lines[1]!, 'a', 9), refused('lines.1.a'));
		assert.throws(() => Reflect.set(readonlyExcept(value, { lines: { $filter: { a: 1 } } }).lines[1]!, 'a', 9), refused('lines.1.a'));
		assert.throws(() => Reflect.set(readonlyExcept(value, { lines: { $filter: undefined } }).lines[1]!, 'a', 9), refused('lines.1.a'));
		assert.throws(() => Reflect.set(readonlyExcept(value, { m: { $slice: 1 } }).m[0]!, '1', 3), refused('m.0.1'));
		assert.throws(() => Reflect.set(readonlyExcept(value, { lines: { $slice: 1, a: false } }).lines[1]!, 'a', 9), refused('lines.1.a'));
		delete select.lines.a;
		select.lines.$slice = 1;
		assert.throws(() => Reflect.set(view.lines[0]!, 'a', 9), refused('lines.0.a'));
	});

	it('should hand out one view of an item read twice, its list given operators beside fields', () => {
		const view = readonlyExcept({ orders: [{ number: '1' }] }, { orders: { $sort: { number: 1 }, number: true } });

		assert.equal(view.orders[0], view.orders[0]);
	});

	it('should read a select as it is at each write', () => {
		const select: { orders: { note?: true, number?: true } } = { orders: { number: true } };
		const view = readonlyExcept({ orders: [{ note: '', number: '1' }] }, select);

		assert.ok(Reflect.set(view.orders[0]!, 'number', '2'));
		delete select.orders.number;
		select.orders.note = true;
		assert.throws(() => Reflect.set(view.orders[0]!, 'number', '3'), refused('orders.0.number'));
	});

	it('should refuse, as it is read, a list\'s operators at a value present and not a list, naming its path', () => {
		const absent: { lines: null | string[] } = { lines: null };

		// @ts-expect-error an operator on the value itself
		assert.throws(() => readonlyExcept({ secret: 'a' }, { $slice: 1 }), /''/);
		// @ts-expect-error an operator on an object
		assert.throws(() => readonlyExcept({ o: { secret: 'a' } }, { o: { $sort: 1 } }).o, /'o'/);
		// @ts-expect-error an operator on an object within a list's item
		assert.throws(() => readonlyExcept({ lines: [{ o: { secret: 'a' } }] }, { lines: { o: { $slice: 1 } } }).lines[0]!.o, /'lines\.0\.o'/);
		assert.ok(readonlyExcept(absent, { lines: { $slice: 1 } }).lines === null);
	});

	it('should refuse a list\'s operators at a string or number, and read a select\'s own keys only', () => {
		const loose: { [key: string]: unknown } = { n: 5, s: 'a' };
		const ownProto: { [key: string]: unknown } = JSON.parse('{ "__proto__": { "$slice": 1 } }');

		assert.throws(() => readonlyExcept(loose, { s: { $slice: 1 } }).s, /'s'/);
		assert.throws(() => readonlyExcept(loose, { n: { $sort: 1 } }).n, /'n'/);
		// @ts-expect-error an operator on a frozen string
		assert.throws(() => Object.getOwnPropertyDescriptor(readonlyExcept(Object.freeze({ s: 'a' }), { s: { $slice: 1 } }), 's'), /'s'/);
		assert.ok(readonlyExcept({}, ownProto));
	});

	it('should take a select that holds itself, as a tree is read', () => {
		interface Tree { children: Tree[], name: string }
		interface TreeSelect { readonly children: TreeSelect, name: true }

		const select: TreeSelect = {
			get children() {
				return select;
			},
			name: true
		};
		const tree: Tree = { children: [{ children: [], name: 'leaf' }], name: 'root' };

		readonlyExcept(tree, select).children[0]!.name = 'renamed';
		assert.equal(tree.children[0]!.name, 'renamed');
	});

	it('should read a select only as far as the value is read: built anew at each level, or deeper than the stack', () => {
		interface Nested { nested?: Nested }
		interface Tree { children: Tree[], name: string }
		interface TreeSelect { readonly children: TreeSelect, name: true }
		type NestedSelect = true | { nested: NestedSelect };

		const fresh = (): TreeSelect => ({
			get children() {
				return fresh();
			},
			name: true
		});
		const tree: Tree = { children: [{ children: [], name: 'leaf' }], name: 'root' };
		let deep: NestedSelect = true;

		for (let depth = 0; depth < 20_000; depth++) {
			deep = { nested: deep };
		}

		readonlyExcept(tree, fresh()).children[0]!.name = 'renamed';
		assert.equal(tree.children[0]!.name, 'renamed');
		assert.ok(readonlyExcept<Nested, NestedSelect>({ nested: { nested: {} } }, deep));
	});

	it('should take a list\'s operators in a select that holds itself over a value that holds itself', () => {
		interface Linked { items: number[], readonly next: Linked }
		interface LinkedSelect { items: { $sort: 1 }, readonly next: LinkedSelect }

		const linked: Linked = {
			items: [3, 1],
			get next() {
				return linked;
			}
		};
		const select: LinkedSelect = {
			items: { $sort: 1 },
			get next() {
				return select;
			}
		};

		assert.equal(readonlyExcept(linked, select).next.next.items[0], 3);
	});

	it('should read no item of a list the select gives no operators', () => {
		let reads = 0;
		const lines = [{ a: 1 }];

		Object.defineProperty(lines, 0, { get: () => {
			reads += 1;

			return { a: 1 };
		} });
		readonlyExcept({ lines }, { lines: { a: true } });
		assert.equal(reads, 0);
	});

	it('should write into the value where the select selects it, at any depth', () => {
		const value = customer();
		const view = readonlyExcept(value, { address: { location: true }, notes: true });

		view.address.location = geocoded;
		view.notes = 'Geocoded';

		assert.deepEqual(value.address.location, geocoded);
		assert.equal(value.notes, 'Geocoded');
	});

	it('should write anywhere below a key selected whole: replacing it, within it, or deleting or defining it', () => {
		const value = customer();
		const view = readonlyExcept(value, { address: true, notes: true, tags: true });

		view.address.city = 'Paris';
		assert.equal(value.address.city, 'Paris');

		view.address = { city: 'Nice', country: 'FR' };
		assert.deepEqual(value.address, { city: 'Nice', country: 'FR' });

		Object.defineProperty(view, 'notes', { configurable: true, enumerable: true, value: 'Moved', writable: true });
		assert.equal(value.notes, 'Moved');

		view.tags.push('partner');
		assert.deepEqual(value.tags, ['vendor', 'partner']);

		delete view.notes;
		assert.equal('notes' in value, false);
	});

	it('should refuse setting, deleting or defining a key it doesn\'t select, naming its path, and leave the value as it was', () => {
		const value = customer();
		const view = readonlyExcept(value, { address: { location: true } });

		assert.throws(() => Reflect.set(view, 'name', 'Acme Ltd'), refused('name'));
		assert.throws(() => Reflect.deleteProperty(view, 'tags'), refused('tags'));
		assert.throws(() => Object.defineProperty(view, 'notes', { value: 'x' }), refused('notes'));
		assert.throws(() => Reflect.set(view.address, 'city', 'Paris'), refused('address.city'));
		assert.throws(() => Reflect.set(view, 'address', {}), refused('address'));

		assert.deepEqual(value, stored);
	});

	it('should hand out what it doesn\'t select read-only all the way down', () => {
		const value = customer();
		const view = readonlyExcept(value, { notes: true });

		assert.throws(() => Reflect.set(view.address, 'city', 'Paris'), refused('address.city'));
		assert.throws(() => (view.tags as string[]).push('partner'), refused('tags.1'));
		assert.throws(() => Reflect.set(view.lines[0]!, 'amount', 0), refused('lines.0.amount'));

		assert.deepEqual(value, stored);
	});

	it('should refuse a change made through a descriptor, a prototype or a freeze, and leave the value extensible', () => {
		const value = customer();
		const view = readonlyExcept(value, { notes: true });

		assert.throws(() => Reflect.set(Object.getOwnPropertyDescriptor(view, 'address')!.value as Address, 'country', 'DE'), refused('address.country'));
		assert.throws(() => Object.setPrototypeOf(view.address, null), refused('address'));
		assert.throws(() => Object.freeze(view.address), refused('address'));
		assert.throws(() => Object.preventExtensions(view), (error: unknown) => error instanceof ReadonlyPathError && error.path === '');

		assert.equal(value.address.country, 'FR');
		assert.equal(Object.isExtensible(value.address), true);
		assert.equal(Object.getPrototypeOf(value.address), Object.prototype);
	});

	it('should read a select of an array as a select of each element, and the array itself as written only selected whole', () => {
		const value = customer();
		const view = readonlyExcept(value, { lines: { amount: true } });

		for (const line of view.lines) line.amount *= 2;

		assert.deepEqual(value.lines.map(line => line.amount), [600, 1200]);
		assert.throws(() => (view.lines as Line[]).push({ amount: 1, item: 'Tea' }), refused('lines.2'));
		assert.throws(() => Reflect.set(view.lines, 0, { amount: 1, item: 'Tea' }), refused('lines.0'));
		assert.throws(() => Reflect.set(view.lines[0]!, 'item', 'Tea'), refused('lines.0.item'));
		assert.throws(() => (view.lines as Line[]).reverse(), refused('lines.0'));
		assert.throws(() => (view.lines as Line[]).splice(0, 1), (error: unknown) => error instanceof ReadonlyPathError);
		assert.deepEqual(value.lines.map(line => line.item), ['Soup', 'Cake']);
	});

	it('should write a view written into a selected key as the value it views, so the stored value holds no view', () => {
		const value = customer();
		const view = readonlyExcept(value, { billing: true, tags: true });

		view.billing = view.address;
		view.tags.push(view.lines[0]!.item);

		assert.equal(value.billing, value.address);
		assert.deepEqual(structuredClone(value).billing, stored.address);

		const next = readonlyExcept(value, { billing: true });

		next.billing!.city = 'Paris';
		assert.equal(value.address.city, 'Paris');
	});

	it('should write a view nested in a new value as the value it views, through a key selected whole', () => {
		const value = customer();
		const view = readonlyExcept(value, { billing: true });

		view.billing = { ...view.address, location: view.address.location ?? geocoded };
		assert.doesNotThrow(() => structuredClone(value));
	});

	it('should read what it doesn\'t select as it is stored, through one view per path', () => {
		const value = customer();
		const view = readonlyExcept(value, { notes: true });

		assert.notEqual(view.address, value.address);
		assert.deepEqual(view.address, stored.address);
		assert.equal(view.address, view.address);
		assert.deepEqual(JSON.parse(JSON.stringify(view)), JSON.parse(JSON.stringify(stored)));
	});

	it('should name the path a value was reached by, when it is reached by two', () => {
		const value = customer();
		const view = readonlyExcept(Object.assign(value, { billing: value.address }), { notes: true });

		assert.throws(() => Reflect.set(view.billing!, 'city', 'Paris'), refused('billing.city'));
		assert.throws(() => Reflect.set(view.address, 'city', 'Paris'), refused('address.city'));
	});

	it('should read a date it doesn\'t select as itself, refusing its setters, and write a date it selects whole', () => {
		const value = customer();
		const view = readonlyExcept(value, { notes: true });

		assert.equal(view.createdAt.getTime(), SIGNED_UP_AT);
		assert.equal(view.createdAt.toISOString(), stored.createdAt.toISOString());
		assert.ok(view.createdAt instanceof Date);
		assert.equal(view.createdAt, view.createdAt);
		assert.throws(() => view.createdAt.setUTCFullYear(1999), refused('createdAt'));
		assert.equal(value.createdAt.getTime(), SIGNED_UP_AT);

		readonlyExcept(value, { createdAt: true }).createdAt.setUTCFullYear(1999);
		assert.equal(value.createdAt.getUTCFullYear(), 1999);
	});

	it('should read a frozen value as it is, where a view of it would break the proxy', () => {
		const frozen = Object.freeze({ address: Object.freeze({ ...stored.address }), notes: 'Frozen' });
		const view = readonlyExcept(frozen, { notes: true });

		assert.equal(view.address, frozen.address);
		assert.equal(Object.getOwnPropertyDescriptor(view, 'address')!.value, frozen.address);
		assert.equal(view.notes, 'Frozen');
	});

	it('should refuse a write through the descriptor of a sealed value\'s property', () => {
		const value = { sealed: Object.seal({ address: { ...stored.address } }) };
		const view = readonlyExcept(value, {});

		assert.throws(() => Reflect.set(Object.getOwnPropertyDescriptor(view.sealed, 'address')!.value as Address, 'city', 'Paris'), refused('sealed.address.city'));
		assert.equal(value.sealed.address.city, stored.address.city);
	});

	it('should write through a select of the whole value, keeping views out of it', () => {
		const value = customer();
		const view = readonlyExcept(value, true);

		view.name = 'Acme Ltd';
		view.billing = view.address;

		assert.equal(value.name, 'Acme Ltd');
		assert.equal(value.billing, value.address);
	});

	it('should refuse every write through a select of nothing', () => {
		const value = customer();

		assert.throws(() => Reflect.set(readonlyExcept(value, false), 'name', 'x'), refused('name'));
		assert.throws(() => Reflect.set(readonlyExcept(value, {}), 'name', 'x'), refused('name'));
	});
});

describe('ReadonlyExcept', () => {
	it('should type the keys a select selects whole as writable, all the way down', () => {
		type Writable = ReadonlyExcept<Customer, { notes: true, tags: true }>;

		const isNotesWritable: IsEqual<Pick<Writable, 'notes'>, { notes?: string }> = true;
		const isTagsWritable: IsEqual<Pick<Writable, 'tags'>, { tags: string[] }> = true;

		assert.ok(isNotesWritable);
		assert.ok(isTagsWritable);
	});

	it('should type everything else read-only, and a key selected by keys within it read-only but for those', () => {
		const view = readonlyExcept(customer(), { address: { location: true }, lines: { amount: true } });

		view.address.location = geocoded;
		for (const line of view.lines) line.amount += 1;

		// Each refused by the types, and by the view if the types are got past.
		assert.throws(() => {
			// @ts-expect-error a key it doesn't select
			view.name = 'Acme Ltd';
		}, refused('name'));
		assert.throws(() => {
			// @ts-expect-error a key beside the one it selects
			view.address.city = 'Paris';
		}, refused('address.city'));
		assert.throws(() => {
			// @ts-expect-error a key selected only by keys within it
			view.address = { city: 'Nice', country: 'FR' };
		}, refused('address'));
		assert.throws(() => {
			// @ts-expect-error an array selected only by its elements' keys
			view.lines.push({ amount: 1, item: 'Tea' });
		}, refused('lines.2'));
		assert.throws(() => {
			// @ts-expect-error a key of an element it doesn't select
			view.lines[0]!.item = 'Tea';
		}, refused('lines.0.item'));
		assert.throws(() => {
			// @ts-expect-error an array it doesn't select
			view.tags.push('partner');
		}, refused('tags.1'));
	});

	it('should check the select against the value, refusing a key it doesn\'t have', () => {
		const value = customer();

		// @ts-expect-error a misspelled key
		assert.ok(readonlyExcept(value, { nmae: true }));
		// @ts-expect-error a key the nested value doesn't have
		assert.ok(readonlyExcept(value, { address: { street: true } }));
	});

	it('should keep a field typed `any` or `unknown` as it is, and an unselected date as a date', () => {
		const isAny: IsEqual<ReadonlyExcept<{ data: any }, { name: true }>['data'], any> = true;
		const isUnknown: IsEqual<ReadonlyExcept<{ data: unknown }, { name: true }>['data'], unknown> = true;
		const isDate: IsEqual<DeepReadonly<Date>, Date> = true;

		assert.ok(isAny);
		assert.ok(isUnknown);
		assert.ok(isDate);
	});

	it('should keep a tuple a tuple, read-only', () => {
		const isTuple: IsEqual<DeepReadonly<{ pair: [number, string] }>['pair'], readonly [number, string]> = true;

		assert.ok(isTuple);
	});

	it('should type a key a select names under an index signature as the select has it', () => {
		const counts: Record<string, Record<string, number>> = { byDay: { mon: 1 }, byYear: { 2024: 3 } };
		const view = readonlyExcept(counts, { byDay: true, byYear: { 2024: true } });

		view.byDay = { tue: 2 };
		view.byYear['2024'] = 4;

		assert.deepEqual(counts, { byDay: { tue: 2 }, byYear: { 2024: 4 } });
	});

	it('should type a union by each variant, and an optional value as optional', () => {
		type Party = { kind: 'company', taxId: string } | { kind: 'person', name: string };
		type Writable = ReadonlyExcept<{ party: Party, previous?: Address | null }, { party: true, previous: { city: true } }>;

		const isParty: IsEqual<Writable['party'], Party> = true;
		const isOptional: IsEqual<undefined extends Writable['previous'] ? true : false, true> = true;

		assert.ok(isParty);
		assert.ok(isOptional);
	});
});
