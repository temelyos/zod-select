# ZodSelect

**ZodSelect** is a strongly typed selection utility library built on top of [Zod](https://github.com/colinhacks/zod) (v4). It allows developers to create dynamic select statements with precise TypeScript inference — perfect for shaping responses in database queries, or APIs. `ZodSelect` ensures that both your types and runtime logic stay in sync — with no external dependencies.

- ✅ Built on Zod v4
- ✅ No external dependencies (`zod` is a peer dependency)
- ✅ Fully type-safe field selections
- ✅ Supports merging multiple Zod Selects
- ✅ Generate Zod schemas from Zod Selects
- ✅ Allows schema refinement and overrides

---

## Install

```bash
pnpm add zod zodselect
# or
npm install zod zodselect
```

`zod` (`^4.6.7`) is a peer dependency: zodselect uses your app's copy, so `instanceof` checks on schemas hold across both.

---

## Example Schema

All examples use the following Zod schema:

```ts
const UserSchema = z.object({
	email: z.string(),
	firstName: z.string(),
	lastName: z.string(),
	address: z.object({
		street: z.string(),
		city: z.string(),
		state: z.string(),
		zip: z.string()
	})
});
```

---

## 🧠 Zod Select with Inferred Type

A single selection object returns a strongly typed result:

```ts
function find<T extends ZodSelect<typeof UserSchema>>(select: T): InferType<typeof UserSchema, T> {
	// ...Find Logic
}

const user = find({
	firstName: true,
	lastName: true,
	address: { street: true }
});
```

```ts
// user inferred as:
{
	firstName: string;
	lastName: string;
	address: { street: string };
}
```

---

## 🔀 Merging Multiple Zod Selects

You can combine multiple select statements and still get precise inference:

```ts
function find<T extends MultiSelect<typeof UserSchema>>(select: T): InferMergedType<typeof UserSchema, T> {
	// ...Find Logic
}

const user = find([
	{ lastName: true },
	{ firstName: true }
]);
```

```ts
// user inferred as:
{
	firstName: string;
	lastName: string;
}
```

---

## 📋 Choose and Order a List's Items

On a list (an array, not a tuple), a select also takes `$filter`, `$sort` and `$slice`: which items come back, and in what order. They apply in that order: filtered, then sorted, then sliced.

```ts
const Schema = z.object({
	orders: z.array(z.object({ number: z.string(), status: z.string(), total: z.number() })),
	tags: z.array(z.string())
});

const select = {
	orders: { $filter: { status: 'open' }, $slice: [0, 10], $sort: { total: -1 }, number: true },
	tags: { $slice: 5, $sort: 1 }
} as const satisfies ZodSelect<typeof Schema>;
```

zodselect types the operators and checks their shape on the wire; the library that reads the data applies them. It doesn't look inside `$filter`: validate a filter from outside yourself before running it.

- On a list of objects, the operators sit beside the fields each item is read with. `$sort` orders by paths within each item (`{ total: -1, 'address.city': 1 }`).
- On a list of values (strings, numbers, dates, lists), there are no fields: `$sort` is `1` or `-1`, and `$filter` is a condition on the value.
- On a list of `z.custom` values, class instances, or objects with a function field, `$sort` takes either form; a class with private members sorts as values only.
- `$slice` is the first `n` items, the last `-n`, or `[skip, n]`. Its type takes any numbers; the wire refuses a non-integer, `0`, a negative skip and a count below 1.
- The operators alone, with no field beside them selected, read the items whole: `{ $slice: 5, total: false }` reads them as `{ $slice: 5 }` does.
- The read type leaves the operators out: `orders` above reads as `{ number: string }[]`.

What `$filter` takes is up to the library that runs it. Type it by augmenting `ListFilterOf`, for example with a query library's filter:

```ts
declare module 'zodselect' {
	interface ListFilterOf<TItem> { filter: Filter<TItem> }
}
```

Without it, `$filter` is a record of conditions for a list of objects and any value for a list of values.

---

## 🧹 Mix Zod Schemas with Zod Selects

You can mix plain field selections with Zod object schemas for flexible results:

```ts
function find<T extends MultiSelect<typeof UserSchema>>(select: T): InferMergedType<typeof UserSchema, T> {
	// ...Find Logic
}

const user = find([
	{ lastName: true },
	z.object({
		address: z.object({ state: z.string() })
	})
]);
```

```ts
// user inferred as:
{
	lastName: string;
	address: { state: string };
}
```

A schema select reads as its own shape, but can't promise more than the schema it selects from, however the select schema was built. Through nested objects, the elements of arrays and tuples, the values of maps and sets, union variants and recursive schemas, at any depth:

- a field the schema may lack is optional: one it has optional, one only its index signature (a record, a template-literal or number record, or a loose object) holds, or one a union variant the select could be read from doesn't have. A select variant is read from the schema's variants that its discriminant allows and that have every field it requires, and from any variant no select variant fits;
- a tuple element past those every tuple of the schema has is optional;
- a value the schema allows `undefined` for keeps `undefined`: a `z.unknown()` or `z.custom()` value may be `undefined`, so it adds it, while a `z.any()` one tells nothing, so it adds nothing;
- a field no variant of the schema has reads as the select schema has it, and so do branded values and objects that aren't plain data (a `Date`, anything with a method, a class instance with private members), which are kept whole.

`null` isn't carried over: a field the schema has nullable reads as the select schema has it. In generic code, where the schema is a type parameter, the select is read over the schema's constraint.

Merging selects keeps a field optional when it is optional in every select that has it.

```ts
const FoundUserSchema = UserSchema.extend({ email: z.string().optional() });

type FoundUser = InferType<typeof FoundUserSchema, typeof UserSchema>;
```

```ts
// FoundUser inferred as:
{
	email?: string | undefined;
	firstName: string;
	lastName: string;
	address: { street: string; city: string; state: string; zip: string };
}
```

---

## 🛠️ Generate Zod Schemas from Zod Selects

Use `refineSchema` to turn a selection into a Zod schema:

```ts
const schema = refineSchema(UserSchema, {
	firstName: true,
	address: true
});
```

```ts
// schema.shape:
{
	firstName: z.ZodString;
	address: z.ZodObject<...>;
}
```

A field the schema doesn't have is a type error, at any depth and even beside valid fields:

```ts
refineSchema(UserSchema, { firstName: true, lastNmae: true }); // ✖ 'lastNmae' is not a field of UserSchema
```

Code that builds a selection generically, whose type the check can't evaluate, calls `refineSchemaUnchecked` instead: the same refinement, with a field the schema doesn't have skipped.

---

## 🧪 Refine Field Types Inline

Selections can refine field types inline using Zod methods:

```ts
const schema = refineSchema(UserSchema, {
	firstName: s => s.optional()
});
```

```ts
// schema.shape:
{
	firstName: z.ZodOptional<z.ZodString>;
}
```

---

## 🧬 Redefine Field Types

Selections can also redefine types entirely:

```ts
const schema = refineSchema(UserSchema, {
	firstName: z.number()
});
```

```ts
// schema.shape:
{
	firstName: z.ZodNumber;
}
```

---

## ✂️ Strip What a Merge Added

A function that needs more than its caller asked for merges its own fields into the select with `mergeSelect`. `stripSelect` hands the value back as the caller's select alone reads it:

```ts
function createUser<T extends MultiSelect<typeof UserSchema> = undefined>(select?: T): InferMergedType<typeof UserSchema, T> {
	const added = { email: true };
	const user = insert(mergeSelect(UserSchema, added, select));

	// `email` is typed and present, whatever the caller selected
	sendWelcome(user.email);

	return stripSelect({ added, schema: UserSchema, select, value: user });
}

const user = createUser({ firstName: true });
```

```ts
// user inferred as:
{
	firstName: string;
}
```

- What `added` selected beyond `select` is removed, at any depth and in each element of an array. Here that is `email`.
- What neither select names is left as it is, such as an id a read always returns.
- A field `added` selected whole and `select` in part is left with that part alone, whatever else it held.
- With no `select`, or the model itself as one (`schema`, the same instance), the whole model was asked for, so nothing is removed.
- A schema select names the fields it declares. What it can't pick into is selected whole: a record, a loose object, a tuple, a transform, a union with a member that isn't an object, and a schema where it holds itself.
- An object that isn't plain data, such as a class instance, is left whole.
- The value passed in is never changed.
- `added` can't give a list's operators, nor read a list that `select` gives operators unless `select` reads it the same way. Either throws, as does an operator given to a value that holds no list.

Pass `select` as the caller gave it, never the merged select: merged, it names what was added too, so nothing is removed.

---

## 🔒 Read-Only Except What a Select Names

`readonlyExcept` hands out a value read-only, except where a select names it. It writes into the value where the select names it, and refuses a write anywhere else, in the types and at runtime, with a `ReadonlyPathError` naming the path:

```ts
const customer = readonlyExcept(stored, { address: { location: true }, notes: true });

customer.address.location = { lat: 45.76, lng: 4.84 };   // written into `stored`
customer.notes = 'Geocoded';                             // written into `stored`

customer.name = 'Acme Ltd';         // type error, and throws ReadonlyPathError: 'name'
customer.address.city = 'Paris';    // type error, and throws ReadonlyPathError: 'address.city'
```

- A key selected `true` is writable all the way down: it can be replaced, written within, deleted or defined.
- A key selected by the keys within it is itself read-only, and writable only where those keys select. A key selected `false`, or left out, isn't selected.
- A select of an array is a select of each element. `{ lines: { amount: true } }` lets each line's `amount` be written, but adding, removing or reordering lines needs `lines: true`.
- A list's operators grant no write: `{ lines: { $slice: 5 } }` makes nothing writable, and beside fields only the fields are. `selectsOverlap` reads operators alone, or beside fields selected `false` or not at all, as the items whole. Operators given to a key that holds no list throw as that key is read; given to the value itself, at the call.
- The select is checked against the value's type, so a misspelled key doesn't compile.
- What the select doesn't name reads as stored, through read-only views: a write through one, through its property descriptor, a change of its prototype or a freeze is refused. A `Date` it doesn't name reads as itself, and its setters throw.
- A view written into a selected key is written as the value it views, so the value never holds a view.

What it doesn't guard:

- A class instance other than a `Date`, such as a `Map` or a `Buffer`, is handed out as it is.
- A property frozen in the value is handed out as it is, as a proxy must.
- `ReadonlyExcept<T, TSelect>` is the type it returns, and `DeepReadonly<T>` the type of what isn't selected. A field typed `any` or `unknown` stays so in the types; only the runtime view refuses a write through it. Being read-only, a part that isn't selected can't be passed where its mutable type is expected.

Two helpers compare selects without a value:

```ts
selectsOverlap({ address: true }, { address: { country: true } });             // true: replacing the address may change the country
selectsOverlap({ address: { location: true } }, { address: { country: true } }); // false

isPathSelected({ lines: { amount: true } }, 'lines.$[].amount');   // true: an array's index and positional segments are skipped
isPathSelected({ address: { location: true } }, 'address');         // false: the whole address isn't selected
```

---

## 🧵 Putting it all together

Combining all methods and types together you can build powerful, type-safe selection and inference using the zod schemas you already have.

```ts
function find<T extends MultiSelect<typeof UserSchema>>(select: T): InferMergedType<typeof UserSchema, T>[] {
	const selectArr = Array.isArray(select) ? select : [select];
	const sel: Record<string, 1> = {};

	for (let schema of selectArr) {
		if (!(schema instanceof ZodType)) {
			schema = refineSchema(UserSchema, schema);
			continue;
		}

		// Crawl each zod schema building the select statement
	}

	// Find Logic
}

function getUsersFromTexas<T extends MultiSelect<typeof UserSchema>>(
	sel: T
): InferMergedType<typeof UserSchema, MergeSelect<typeof UserSchema, { address: boolean }, T>>[] {
	const users = find(
		// Use the merge select function to combined a ZodSelect with a MultiSelect
		mergeSelect(UserSchema, { address: true }, sel)
	);

	return users.filter((user) =>
		// At this point the user object has address and whatever fields are specified in the
		// passed in select but VS code doesn't know what fields are going to be passed in at
		// runtime. It does know that address was selected inside this function so it is
		// strongly typed with a fully selected address object
		user.address.state === 'TX'
	);
}

const users = getUsersFromTexas({
	firstName: true,
	lastName: true
});

// At this point we know what fields we selected and the extra fields added by the
// getUsersFromTexas function
```

```ts
// user inferred as:
{
	firstName: string;
	lastName: string;
	address: {
		street: string;
		city: string;
		state: string;
		zip: string;
	};
}[]
```