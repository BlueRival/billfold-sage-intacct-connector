// Records whose fields Sage Intacct names differently from object to object, read under one set of
// names. A table gives the field of the API for each name, so one mapping serves several objects.

import { z } from 'zod';
import type { Source } from './reads';

type Names<K extends string> = Readonly<Record<K, string | undefined>>;

// A number can come as text or as a number, and a field without a value as null.
const Value = z
  .union([z.string(), z.number(), z.boolean()])
  .nullish()
  .transform(value =>
    value === null || value === undefined || value === ''
      ? undefined
      : String(value),
  );
const Row = z.record(z.string(), Value).readonly();

type Named = Record<string, string | undefined>;

/** A source whose records have the names of the table. A name without a field has no value. */
export function namedSource<K extends string, V>(
  source: Pick<Source<V>, 'object' | 'type'>,
  names: Names<K>,
  schema: z.ZodType<V, Named>,
): Source<V> {
  const pairs = Object.entries<string | undefined>(names).flatMap(
    ([name, field]) => (field === undefined ? [] : [{ name, field }]),
  );
  return {
    ...source,
    fields: pairs.map(({ field }) => field),
    schema: Row.transform(row =>
      Object.fromEntries(pairs.map(({ name, field }) => [name, row[field]])),
    ).pipe(schema),
  };
}
