// Lists the records of an object, a page at a time, and reads one by its key. Written from (read
// 2026-12-27) https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api/api-essentials/query-service:
// - a query names each field it wants, and `*` is not allowed; a field of a record that is referred to
//   is written with a dot, in the question and in the answer;
// - start counts from 1, size is 4,000 at most, and `next` is where the next page starts, or null;
// - includePrivate adds the records that belong to one entity of the company. Without it a sign-in at
//   the top level gets only the shared ones;
// - every filter given has to hold.
// The page does not say that the order stays the same without orderBy, so each query orders by key.
// It says every field can be filtered on, except those that can only be written, hold a list or are
// deprecated, and audit.modifiedDateTime is none of these. No real company has confirmed it yet.

import type { ListQuery, Page } from '@billfold/server';
import {
  createError,
  decodeCursor,
  encodeCursor,
  err,
  ok,
} from '@billfold/server/connector';
import type {
  CallContext,
  JsonValue,
  ObjectHandler,
  Result,
} from '@billfold/server/connector';
import { z } from 'zod';
import type { Mapped } from './map/common';
import { queryRead } from './request';

/** The records of one object, and the fields that are read of each. */
export interface Source<V> {
  /** For example `general-ledger/account`. */
  readonly object: string;
  /** What the operations of the log start with, for example `account`. */
  readonly type: string;
  /** The fields that a query asks for: those of the schema. */
  readonly fields: readonly string[];
  readonly schema: z.ZodType<V>;
}

/** One condition, for example `{ $eq: { key: '12' } }`. */
export type Filter = Readonly<
  Record<string, Readonly<Record<string, JsonValue>>>
>;

interface Asked {
  readonly start: number;
  readonly size: number;
  readonly filters: readonly Filter[];
}

export interface Found<V> {
  readonly records: readonly V[];
  readonly next: number | undefined;
}

const MOST = 4000;

const queryOf = <V>(
  { object, fields }: Source<V>,
  { start, size, filters }: Asked,
): Readonly<Record<string, JsonValue>> => ({
  object,
  fields,
  ...(filters.length === 0 ? {} : { filters }),
  filterParameters: { includePrivate: true },
  orderBy: [{ key: 'asc' }],
  start,
  size: Math.min(size, MOST),
});

/** One page of an object. */
export async function pageOf<V>(
  ctx: CallContext,
  source: Source<V>,
  asked: Asked,
): Promise<Result<Found<V>>> {
  const answer = z.object({
    'ia::result': z.array(source.schema).readonly(),
    'ia::meta': z.object({ next: z.int().nullish() }),
  });
  const found = await ctx.http.json(
    queryRead(queryOf(source, asked), `${source.type}.list`),
    answer,
  );
  return found.ok
    ? ok({
        records: found.value.value['ia::result'],
        next: found.value.value['ia::meta'].next ?? undefined,
      })
    : found;
}

/** Every record of an object that passes the filters. */
export async function allOf<V>(
  ctx: CallContext,
  source: Source<V>,
  filters: readonly Filter[] = [],
): Promise<Result<readonly V[]>> {
  const records: V[] = [];
  let start: number | undefined = 1;
  while (start !== undefined) {
    const page: Result<Found<V>> = await pageOf(ctx, source, {
      start,
      size: MOST,
      filters,
    });
    if (!page.ok) {
      return page;
    }
    records.push(...page.value.records);
    start = page.value.next;
  }
  return ok(records);
}

/** The mapped records, or a failure when one of them could not be mapped. */
export function mapped<R>(records: readonly Mapped<R>[]): Result<readonly R[]> {
  const all = records.flatMap(one => (one === undefined ? [] : [one]));
  return all.length === records.length
    ? ok(all)
    : err(createError('response_invalid'));
}

const sinceFilters = ({ modifiedSince }: ListQuery): readonly Filter[] =>
  modifiedSince === undefined
    ? []
    : [{ $gte: { 'audit.modifiedDateTime': modifiedSince } }];

/** The filters of a list of records that can be archived. */
export const activeOnly = ({
  includeArchived,
}: ListQuery): readonly Filter[] =>
  includeArchived === true ? [] : [{ $eq: { status: 'active' } }];

/** An object, and how its records become unified ones. */
export interface Target<V, R> {
  readonly source: Source<V>;
  /** What every record has to pass, in a list and in a read by key. */
  readonly only?: readonly Filter[];
  /** The other filters of a list, apart from the time of the last change. */
  readonly filtersOf: (query: ListQuery) => readonly Filter[];
  /** Maps records, with whatever else has to be read for them. */
  readonly complete: (
    ctx: CallContext,
    records: readonly V[],
  ) => Promise<Result<readonly Mapped<R>[]>>;
}

/** Maps each record on its own. */
export const each =
  <V, R>(map: (record: V) => Mapped<R>): Target<V, R>['complete'] =>
  async (_ctx, records) =>
    await Promise.resolve(ok(records.map(record => map(record))));

/** What every list can be asked: where to go on, and how many records it wants. */
type Paged = Pick<ListQuery, 'cursor' | 'pageSize'>;

/** One object as a part of a list, without the shape of its own records. */
export interface Part<R, Q extends Paged = ListQuery> {
  readonly read: (
    ctx: CallContext,
    query: Q,
    start: number,
  ) => Promise<Result<Found<R>>>;
}

const PAGE = 100;

/** An object as a part of a list. */
export const partOf = <V, R>({
  source,
  only = [],
  filtersOf,
  complete,
}: Target<V, R>): Part<R> => ({
  read: async (ctx, query, start) => {
    const page = await pageOf(ctx, source, {
      start,
      size: query.pageSize ?? PAGE,
      filters: [...only, ...filtersOf(query), ...sinceFilters(query)],
    });
    if (!page.ok) {
      return page;
    }
    const found = await complete(ctx, page.value.records);
    const records = found.ok ? mapped(found.value) : found;
    return records.ok
      ? ok({ records: records.value, next: page.value.next })
      : records;
  },
});

// The object that is read, and where its next page starts.
const Cursor = z.strictObject({
  v: z.literal(1),
  part: z.int().min(0),
  start: z.int().min(1),
});
type Cursor = z.infer<typeof Cursor>;
const FIRST: Cursor = { v: 1, part: 0, start: 1 };

/** The next page of this object, else the start of the next object, else none. */
function nextOf(
  at: Cursor,
  next: number | undefined,
  parts: number,
): Cursor | undefined {
  if (next !== undefined) {
    return { ...at, start: next };
  }
  const part = at.part + 1;
  return part < parts ? { ...FIRST, part } : undefined;
}

export type Reads<R> = Required<
  Pick<ObjectHandler<R, never, never>, 'list' | 'get'>
>;

/** The list of one object, or of several after each other. */
export const listOf =
  <R, Q extends Paged = ListQuery>(
    parts: readonly Part<R, Q>[],
  ): ((ctx: CallContext, query: Q) => Promise<Result<Page<R>>>) =>
  async (ctx, query) => {
    const at =
      query.cursor === undefined
        ? ok(FIRST)
        : decodeCursor(query.cursor, Cursor);
    if (!at.ok) {
      return at;
    }
    const part = parts[at.value.part];
    if (part === undefined) {
      return err(createError('cursor_expired'));
    }
    const page = await part.read(ctx, query, at.value.start);
    if (!page.ok) {
      return page;
    }
    const next = nextOf(at.value, page.value.next, parts.length);
    return ok({
      items: page.value.records,
      ...(next === undefined ? {} : { nextCursor: encodeCursor(next) }),
    });
  };

// The keys of records are whole numbers.
export const KEY = /^[1-9][0-9]*$/;

/** The read of one object by key. It is a query too, so it has the same fields as a list. */
export const getOf =
  <V, R>({ source, only = [], complete }: Target<V, R>) =>
  async (ctx: CallContext, key: string): Promise<Result<R>> => {
    if (!KEY.test(key)) {
      return err(createError('not_found'));
    }
    const page = await pageOf(ctx, source, {
      start: 1,
      size: 1,
      filters: [{ $eq: { key } }, ...only],
    });
    const found = page.ok ? await complete(ctx, page.value.records) : page;
    const records = found.ok ? mapped(found.value) : found;
    if (!records.ok) {
      return records;
    }
    const [record] = records.value;
    return record === undefined ? err(createError('not_found')) : ok(record);
  };

export type Get<R> = (ctx: CallContext, id: string) => Promise<Result<R>>;

/** Reads by an id that names its object, such as `vendor:51`. */
export function namedGet<R>(gets: ReadonlyMap<string, Get<R>>): Get<R> {
  return async (ctx, id) => {
    const [name = '', key = '', ...rest] = id.split(':');
    const get = rest.length === 0 ? gets.get(name) : undefined;
    return get === undefined
      ? err(createError('not_found'))
      : await get(ctx, key);
  };
}

/** The list and the read of records of several objects of one form. An id is `<name>:<key>`. */
export const namedReads = <V, R>(
  targets: readonly (readonly [string, Target<V, R>])[],
): Reads<R> => ({
  list: listOf(targets.map(([, target]) => partOf(target))),
  get: namedGet(
    new Map(targets.map(([name, target]) => [name, getOf(target)])),
  ),
});

/** The list and the read by key of one object. */
export const readsOf = <V, R>(target: Target<V, R>): Reads<R> => ({
  list: listOf([partOf(target)]),
  get: getOf(target),
});
