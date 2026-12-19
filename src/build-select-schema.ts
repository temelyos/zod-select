import { z, ZodBoolean, ZodIntersection, ZodLazy, ZodObject, ZodOptional, ZodRecord, ZodTuple, ZodType, ZodUnion } from 'zod';
import { $ZodRecordKey } from 'zod/v4/core';

import { ZodSelect } from './select.js';
import { getInnerType, isListOperator, isZodArray, isZodLazy, isZodObject, isZodObjectLoose, isZodRecord, isZodUnion, unwrapWrapper } from './utilities.js';

export type BasicSelect =
	ZodObject<
		Readonly<{
			[k: string]: Clause | ZodLazy<Clause>
		}>
	>
	| ZodRecord<
		$ZodRecordKey, Clause | ZodLazy<Clause>
	>;

type Clause = ZodOptional<ZodBoolean> | ZodOptional<ZodUnion<readonly [ZodBoolean, BasicSelect | ListSelect]>>;

/**
 * What a list's items can be, as its select reads them: objects or records, objects with a function or custom field,
 * lists or tuples, custom values a select can't see into, unknown values, or other values. A union's items are the
 * first of these that any of its members is.
 */
const LIST_KINDS = ['objects', 'methods', 'lists', 'customs', 'unknowns', 'values'] as const;

type ListKind = (typeof LIST_KINDS)[number];

/** A list's select: its items' fields and its operators, or for a list of lists, its items' fields or its operators. */
type ListSelect = ZodObject | ZodUnion<readonly [ZodType, ZodObject]>;

/** The select of a list, by the schema of its items. */
const listClauses = new WeakMap<ZodType, Clause | ZodLazy<Clause>>();

/** The kind of items each list select reads, kept so merging a union's variants keeps operators only where all agree. */
const listKinds = new WeakMap<ZodType, ListKind>();

/** An order: ascending or descending. */
const listOrder = z.literal([-1, 1]);

const listSlice = z
	.union([z.int().positive(), z.int().negative(), z.tuple([z.int().min(0), z.int().positive()])])
	.optional();

/** An order of a list of objects: one path or more, each segment of it neither empty nor starting with `$`. */
const pathSort = z
	.record(z.string().regex(/^[^$.][^.]*(?:\.[^$.][^.]*)*$/), listOrder)
	.refine(sort => Object.keys(sort).length > 0);

/**
 * The operators of a list of custom values or of objects with a function field, which the types can't tell apart:
 * either order.
 */
const customListOperators = {
	$filter: z.unknown().optional(),
	$slice: listSlice,
	$sort: z.union([listOrder, pathSort]).optional()
};

/** The operators of a list of objects. */
const objectListOperators = {
	$filter: z.record(z.string(), z.unknown()).optional(),
	$slice: listSlice,
	$sort: pathSort.optional()
};

/** The operators where no list is: refused. */
const refusedListOperators = {
	$filter: z.never().optional(),
	$slice: z.never().optional(),
	$sort: z.never().optional()
};

/** The operators of a list of values. */
const valueListOperators = {
	$filter: z.unknown().optional(),
	$slice: listSlice,
	$sort: listOrder.optional()
};

function buildSelect(
	schema: ZodType,
	cache = new Map<ZodType, Clause | ZodLazy<Clause>>()
): Clause | ZodLazy<Clause> {
	const element = listElement(schema);

	if (element !== undefined) {
		let list = listClauses.get(element);

		if (list === undefined) {
			const item = buildSelect(getInnerType(element, false), cache);

			list = isZodLazy(item)
				? z.lazy(() => listClause(resolvedClause(item), listKind(element)))
				: listClause(item, listKind(element));
			listClauses.set(element, list);
		}

		return list;
	}

	schema = getInnerType(schema, false);

	if (cache.has(schema)) {
		return cache.get(schema)!;
	}

	if (isZodLazy(schema)) {
		const select = z.lazy(() => {
			return buildSelect(schema.def.getter(), cache) as Clause;
		});

		cache.set(schema, select);

		return select;
	}

	if (isZodObject(schema)) {
		const shape: Record<string, Clause | ZodLazy<Clause>> = {};

		// Stands in for this object while its fields are built, so a field that comes back to it, as a getter can,
		// resolves. It is only read once parsing starts, after `result` below is set.
		cache.set(schema, z.lazy(() => result));

		for (const key in schema.shape) {
			shape[key] = buildSelect(schema.shape[key], cache);
		}

		const select = isZodObjectLoose(schema) ? z.object(refusedListOperators).extend(shape) : z.strictObject(shape);

		const result: Clause = z.union([z.boolean(), select]).optional();

		cache.set(schema, result);

		return result;
	}

	if (isZodRecord(schema)) {
		const valueType = schema.def.valueType as ZodType;
		const select = buildSelect(valueType, cache);

		// A record select means: either a boolean, or a record of the same key type with select-values
		const result = z.union([
			z.boolean(),
			z.record(schema.def.keyType, select).refine(value => !Object.keys(value).some(isListOperator))
		]).optional();

		cache.set(schema, result);

		return result;
	}

	if (schema.def.type === 'unknown') {
		const result = z
			.union([
				z.boolean(),
				z.record(
					z.string(),
					z.lazy(() => buildSelect(schema, cache) as Clause)
				)
			])
			.optional();

		cache.set(schema, result);
		return result;
	}

	let types: undefined | ZodType[];

	if (schema.def.type === 'intersection') {
		types = [(schema as ZodIntersection).def.left as ZodType, (schema as ZodIntersection).def.right as ZodType];
	}

	if (schema.def.type === 'tuple') {
		types = (schema as ZodTuple).def.items as ZodType[];
	}

	if (schema.def.type === 'union') {
		types = ((schema as ZodUnion).def.options as ZodType[])
			.filter(option => !['null', 'undefined'].includes(option.def.type));

		if (types.length === 1) {
			return buildSelect(types[0]!, cache);
		}
	}

	if (types) {
		return mergeSelects(types.map(type => buildSelect(type, cache)), false);
	}

	return z.boolean().optional();
}

export function buildSelectSchema<T extends ZodType<object> | ZodUnion>(schema: T): ZodType<ZodSelect<T, true>, ZodSelect<T, true>> {
	const result = buildSelect(schema);

	if (isZodLazy(result)) {
		return (result.def.getter().def.innerType as ZodUnion).def.options[1] as ZodType<ZodSelect<T, true>, ZodSelect<T, true>>;
	}

	return (result.def.innerType as ZodUnion).def.options[1] as ZodType<ZodSelect<T, true>, ZodSelect<T, true>>;
}

/**
 * The select of a list whose items `item` selects: the items' fields with the list's operators beside them, the keys of
 * records or unknown values with theirs. A list of lists takes its items' fields or its operators, not both.
 */
function listClause(item: Clause, kind: ListKind): Clause {
	const itemSelect = selectOf(item);
	let select: ListSelect;

	if (itemSelect === undefined) {
		select = operatorsGiven((kind === 'customs') ? customListOperators : valueListOperators);
	} else if (((kind === 'objects') || (kind === 'methods')) && isZodObject(itemSelect)) {
		select = itemSelect.extend((kind === 'methods') ? customListOperators : objectListOperators);
	} else if (((kind === 'objects') || (kind === 'unknowns')) && isZodRecord(itemSelect)) {
		select = z
			.strictObject((kind === 'unknowns') ? valueListOperators : objectListOperators)
			.catchall(itemSelect.def.valueType)
			.refine((value) => {
				const fields = Object.entries(value).filter(([key]) => !isListOperator(key));

				return itemSelect.safeParse(Object.fromEntries(fields)).success;
			});
	} else {
		select = z.union([itemSelect, operatorsGiven(valueListOperators)]);
	}

	listKinds.set(select, kind);

	return z.union([z.boolean(), select]).optional();
}

/** The items' schema of a list, through what wraps it, a lazy aside; nothing for any other schema. */
function listElement(schema: ZodType): undefined | ZodType {
	for (let inner: undefined | ZodType = schema; inner !== undefined; inner = unwrapWrapper(inner)) {
		if (isZodArray(inner)) {
			return inner.def.element;
		}
	}

	return undefined;
}

/** What a list of `element` holds, through what wraps it and every lazy. */
function listKind(element: ZodType): ListKind {
	let inner = element;

	for (let next: undefined | ZodType = element; next !== undefined;) {
		inner = next;
		next = unwrapWrapper(inner) ?? (isZodLazy(inner) ? inner.def.getter() : undefined);
	}

	if (isZodUnion(inner)) {
		const kinds = inner.def.options.map(listKind);

		return LIST_KINDS.find(kind => kinds.includes(kind)) ?? 'values';
	}

	if (isZodArray(inner) || (inner.def.type === 'tuple')) {
		return 'lists';
	}

	if (isZodObject(inner)
		&& Object.values(inner.shape).some(field => ['custom', 'function'].includes(getInnerType(field).def.type))) {
		return 'methods';
	}

	if (['intersection', 'object', 'record'].includes(inner.def.type)) {
		return 'objects';
	}

	return (inner.def.type === 'unknown') ? 'unknowns' : (inner.def.type === 'custom') ? 'customs' : 'values';
}

/** A select for a value of any of the clauses' types: their object selects' keys, a key two of them share merged in turn. */
function mergeClauses(clauses: Clause[], isListKept: boolean): Clause {
	const keySelects: Record<string, (Clause | ZodLazy<Clause>)[]> = {};
	const kinds = new Set(clauses.map((clause) => {
		const select = selectOf(clause);

		return (select === undefined) ? undefined : listKinds.get(select);
	}));
	const kind = (isListKept && (kinds.size === 1)) ? [...kinds][0] : undefined;
	let isStrict = false;

	for (const clause of clauses) {
		if (clause.def.innerType.def.type === 'union') {
			const obj = getInnerType(clause.def.innerType.def.options[1]) as ZodObject;

			for (const key in obj.shape) {
				if ((kind !== undefined) || !listKinds.has(obj) || !isListOperator(key)) {
					(keySelects[key] ??= []).push(obj.shape[key]);
				}
			}

			if (!isZodObjectLoose(obj)) {
				isStrict = true;
			}
		}
	}

	const shape: Record<string, Clause | ZodLazy<Clause>> = {};

	for (const [key, selects] of Object.entries(keySelects)) {
		const distinct = [...new Set(selects)];

		shape[key] = (distinct.length === 1) ? distinct[0]! : mergeKeySelects(distinct);
	}

	let result = z.object(shape);

	if (isStrict) {
		result = result.strict();
	}

	if (kind !== undefined) {
		listKinds.set(result, kind);
	} else if (!isStrict) {
		result = result.extend(refusedListOperators);
	}

	return z.union([z.boolean(), result]).optional();
}

/**
 * The selects of one key that several variants share: a plain boolean when none selects into an object, the operators of
 * lists kept only where every variant holds a list.
 */
function mergeKeySelects(selects: (Clause | ZodLazy<Clause>)[]): Clause | ZodLazy<Clause> {
	const isNested = (select: Clause | ZodLazy<Clause>) => isZodLazy(select) || (select.def.innerType.def.type === 'union');

	if (!selects.some(isNested)) {
		return selects[0]!;
	}

	return mergeSelects(selects.filter(isNested), selects.every(isNested));
}

/**
 * Selects merged into one, lazily when any is lazy, as a recursive one may not be built yet. The operators of lists are
 * kept where `isListKept`, the selects being those of one key that each variant of a union holds a list in.
 */
function mergeSelects(selects: (Clause | ZodLazy<Clause>)[], isListKept: boolean): Clause | ZodLazy<Clause> {
	if (selects.some(select => isZodLazy(select))) {
		return z.lazy(() => mergeClauses(
			selects.map(select => (isZodLazy(select) ? select.def.getter() : select)),
			isListKept
		));
	}

	return mergeClauses(selects as Clause[], isListKept);
}

/** A list's operators `operators`, one of them given at least. */
function operatorsGiven(operators: typeof customListOperators | typeof valueListOperators): ZodObject {
	return z.strictObject(operators).refine(given => Object.keys(given).length > 0);
}

/** A select, through every lazy one. */
function resolvedClause(clause: Clause | ZodLazy<Clause>): Clause {
	return isZodLazy(clause) ? resolvedClause(clause.def.getter()) : clause;
}

/** The select within a clause: its object or list select, or nothing where it takes a boolean alone. */
function selectOf(clause: Clause): BasicSelect | ListSelect | undefined {
	return (clause.def.innerType.def.type === 'union') ? clause.def.innerType.def.options[1] : undefined;
}
