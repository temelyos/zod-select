import { ZodArray, ZodCatch, ZodDefault, ZodLazy, ZodNonOptional, ZodNullable, ZodObject, ZodOptional, ZodPipe, ZodPrefault, ZodReadonly, ZodRecord, ZodType, ZodUnion, ZodUnknown } from 'zod';

/** Throws where `select` gives a list's operators to `value`, there and not a list, naming its dotted `path`. */
export function assertListOperatorsOnList(value: unknown, select: unknown, path: string): void {
	if ((value !== null) && (value !== undefined) && !Array.isArray(value) && isKeyed(select)
		&& Object.keys(select).some(isListOperator)) {
		throw new Error(`A list's operators are given to '${path}', which holds no list.`);
	}
}

/**
 * Throws where `select` gives a list's operators to a value within `value` that is there and not a list, naming its
 * dotted path: the operators choose a list's items, and nothing else has any. It reads `value` only along the paths
 * to the operators, and the items of a list only where a field of them holds operators in turn.
 */
export function assertListOperatorsOnLists(value: unknown, select: unknown, path = ''): void {
	if (!holdsListOperator(select) || (value === null) || (value === undefined)) {
		return;
	}

	if (Array.isArray(value)) {
		const fields = Object.fromEntries(Object.entries(select).filter(([key]) => !isListOperator(key)));

		if (holdsListOperator(fields)) {
			value.forEach((element: unknown, index) => assertListOperatorsOnLists(element, fields, `${path}.${index}`));
		}

		return;
	}

	assertListOperatorsOnList(value, select, path.slice(1));

	for (const [key, keySelect] of Object.entries(select)) {
		const keyValue = (isKeyed(value) && Object.hasOwn(value, key)) ? value[key] : undefined;

		assertListOperatorsOnLists(keyValue, keySelect, `${path}.${key}`);
	}
}

export function getInnerType(schema: ZodType, unwrapLazy = true): ZodType {
	const unwrapped = unwrapWrapper(schema);

	if (unwrapped) {
		return getInnerType(unwrapped, unwrapLazy);
	}

	if (schema instanceof ZodArray) {
		return getInnerType(schema.def.element as ZodType, unwrapLazy);
	}

	if (unwrapLazy && schema instanceof ZodLazy) {
		return getInnerType(schema.def.getter() as ZodType);
	}

	return schema;
}

/** The keys of a list's select that are its operators rather than fields of its items. */
const LIST_OPERATORS: readonly string[] = ['$filter', '$slice', '$sort'];

/**
 * Whether `select` gives a list's operators anywhere: at its own keys, or within a field it selects. A schema given as
 * a field's select holds none, and a select reached again within itself is read once.
 */
export function holdsListOperator(
	select: unknown,
	seen = new WeakSet<object>()
): select is { readonly [key: string]: unknown } {
	if (!isKeyed(select) || isZodType(select) || seen.has(select)) {
		return false;
	}

	seen.add(select);

	return Object.keys(select).some(key => isListOperator(key) || holdsListOperator(select[key], seen));
}

/** Whether `value` is an object whose keys can be read. */
export function isKeyed(value: unknown): value is { readonly [key: string]: unknown } {
	return (typeof value === 'object') && (value !== null);
}

/** Whether `key` names one of a list's operators: `$filter`, `$slice` or `$sort`. */
export function isListOperator(key: string): boolean {
	return LIST_OPERATORS.includes(key);
}

/**
 * Whether `select` gives a list operators and no field, beside them only fields selected `false` or not at all: it
 * reads the list's items whole.
 */
export function isOperatorsOnly(select: unknown): boolean {
	if (!isKeyed(select)) {
		return false;
	}

	const entries = Object.entries(select);

	return entries.some(([key]) => isListOperator(key))
		&& entries.every(([key, value]) => isListOperator(key) || (value === false) || (value === undefined));
}

export function isZodArray(obj: unknown): obj is ZodArray<ZodType> {
	return isZodType(obj) && (obj.def.type === 'array');
}

export function isZodCatch(obj: unknown): obj is ZodCatch<ZodType> {
	return isZodType(obj) && (obj.def.type === 'catch');
}

export function isZodDefault(obj: unknown): obj is ZodDefault<ZodType> {
	return isZodType(obj) && (obj.def.type === 'default');
}

export function isZodLazy(obj: unknown): obj is ZodLazy<ZodType> {
	return isZodType(obj) && (obj.def.type === 'lazy');
}

export function isZodNonOptional(obj: unknown): obj is ZodNonOptional<ZodType> {
	return isZodType(obj) && (obj.def.type === 'nonoptional');
}

export function isZodNullable(obj: unknown): obj is ZodNullable<ZodType> {
	return isZodType(obj) && (obj.def.type === 'nullable');
}

export function isZodObject(obj: unknown, isLoose?: boolean): obj is ZodObject {
	if (!isZodType(obj) || (obj.def.type !== 'object')) {
		return false;
	}

	if (typeof isLoose === 'undefined') {
		return true;
	}

	return isLoose === isZodUnknown((obj as ZodObject).def.catchall);
}

export function isZodObjectLoose(obj: ZodObject): boolean {
	return !!isZodUnknown(obj.def.catchall as ZodType);
}

export function isZodOptional(obj: unknown): obj is ZodOptional<ZodType> {
	return isZodType(obj) && (obj.def.type === 'optional');
}

export function isZodPipe(obj: unknown): obj is ZodPipe {
	return isZodType(obj) && (obj.def.type === 'pipe');
}

export function isZodPrefault(obj: unknown): obj is ZodPrefault<ZodType> {
	return isZodType(obj) && (obj.def.type === 'prefault');
}

export function isZodReadonly(obj: unknown): obj is ZodReadonly<ZodType> {
	return isZodType(obj) && (obj.def.type === 'readonly');
}

export function isZodRecord(obj: unknown): obj is ZodRecord {
	return isZodType(obj) && (obj.def.type === 'record');
}

export function isZodTransform(obj: unknown): boolean {
	return isZodType(obj) && (obj.def.type === 'transform');
}

export function isZodType(obj: unknown): obj is ZodType {
	return typeof obj === 'object' && obj !== null && 'def' in obj && 'safeParse' in obj && typeof (obj as ZodType).safeParse === 'function';
}

export function isZodUnion(obj: unknown): obj is ZodUnion<ZodType[]> {
	return isZodType(obj) && (obj.def.type === 'union');
}

export function isZodUnknown(obj: unknown): obj is ZodUnknown {
	return isZodType(obj) && (obj.def.type === 'unknown');
}

/**
 * The schema a value-preserving wrapper holds: optional, nullable, default, prefault, catch, nonoptional, readonly,
 * or a pipe's output side. `undefined` for anything else, including a pipe into a transform, whose output has no schema.
 */
export function unwrapWrapper(schema: ZodType): undefined | ZodType {
	if (
		schema instanceof ZodOptional
		|| schema instanceof ZodNullable
		|| schema instanceof ZodDefault
		|| schema instanceof ZodPrefault
		|| schema instanceof ZodCatch
		|| schema instanceof ZodNonOptional
		|| schema instanceof ZodReadonly
	) {
		return schema.def.innerType as ZodType;
	}

	if (schema instanceof ZodPipe && !isZodTransform(schema.def.out)) {
		return schema.def.out as ZodType;
	}

	return undefined;
}
