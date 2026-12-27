// Creates, changes and deletes tax details. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Tax, Order entry tax details and
// Purchasing tax details, the POST, PATCH and DELETE, read 2026-12-27).
// - What puts a tax detail in the tax return is `taxUniqueId`, whose "valid identifiers are predetermined by
//   internal Sage requirements", with its tax solution, its authority and its category. A new detail takes them
//   from the one that the caller names, and its ledger account too. So one has to be named, and it says whether
//   the new one is for sales or for purchases.
// - The limits of the other one are its own, and are not taken.
// - The name is the `id`, which only a create takes.
// - "Any fields not provided remain unchanged" in a change.

import { TaxRateCreate, TaxRateUpdate } from '@billfold/server';
import type { CreateOptions, TaxRate } from '@billfold/server';
import { createError, err, ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import { z } from 'zod';
import { given } from './map/body';
import type { Body } from './map/body';
import { keyIn, refTo } from './map/document-body';
import { namedSource } from './named';
import { KEY, allOf, namedGet } from './reads';
import type { Get, Source } from './reads';
import { changeOne, createOne, deleteOf } from './writes';

const Text = z.string().optional();
const Place = z.object({
  identifier: Text,
  category: Text,
  range: Text,
  reverse: Text,
  german: Text,
  expense: Text,
  label: Text,
  authority: Text,
  account: Text,
  solution: Text,
});
type Place = z.infer<typeof Place>;

/** One of the two objects that hold tax details. */
export interface TaxObject {
  /** What the unified ids of its records start with. */
  readonly side: 'sales' | 'purchases';
  readonly object: string;
  readonly get: Get<TaxRate>;
}

interface Kind extends TaxObject {
  /** The field with the ledger account of the tax. */
  readonly account: 'salesGLAccount' | 'purchaseGLAccount';
  readonly source: Source<Place>;
}

/** A tax detail for purchases has no account label. */
const kindOf = (one: TaxObject): Kind => {
  const isSales = one.side === 'sales';
  const account = isSales ? 'salesGLAccount' : 'purchaseGLAccount';
  return {
    ...one,
    account,
    source: namedSource(
      { object: one.object, type: 'tax_rate' },
      {
        identifier: 'taxUniqueId',
        category: 'taxRate',
        range: 'amountToTax',
        reverse: 'reverseCharge',
        german: 'germanTaxDetailKey',
        expense: 'useExpenseAccount',
        label: isSales ? 'accountLabel.key' : undefined,
        authority: 'taxAuthority.key',
        account: `${account}.key`,
        solution: 'taxSolution.key',
      },
      Place,
    ),
  };
};

const flag = (text: string | undefined): boolean | undefined =>
  text === undefined ? undefined : text === 'true';

/** The fields that put a tax detail in the same place as another. */
const placeTo = (place: Place, account: Kind['account']): Body =>
  given({
    taxUniqueId: place.identifier,
    taxRate: place.category,
    amountToTax: place.range,
    reverseCharge: flag(place.reverse),
    germanTaxDetailKey:
      place.german === undefined ? undefined : Number(place.german),
    useExpenseAccount: flag(place.expense),
    accountLabel: refTo('key', place.label),
    taxAuthority: refTo('key', place.authority),
    [account]: refTo('key', place.account),
    taxSolution: refTo('key', place.solution),
  });

const NO_RATE = err(
  createError('rejected', {
    reason: 'other',
    issues: [
      { path: 'reportedLikeId', message: 'There is no such rate to follow.' },
    ],
  }),
);

/** The place of the tax rate with this id. */
async function placeOf(
  ctx: CallContext,
  { side, source, account }: Kind,
  id: string,
): Promise<Result<Body>> {
  const key = keyIn(id);
  if (id !== `${side}:${key}` || !KEY.test(key)) {
    return NO_RATE;
  }
  const found = await allOf(ctx, source, [{ $eq: { key } }]);
  if (!found.ok) {
    return found;
  }
  const [place] = found.value;
  return place === undefined ? NO_RATE : ok(placeTo(place, account));
}

const percentTo = (percent?: string): number | undefined =>
  percent === undefined ? undefined : Number(percent);

const createIn =
  (kinds: readonly Kind[]) =>
  async (
    ctx: CallContext,
    { name, ratePercent, reportedLikeId }: TaxRateCreate,
    options?: CreateOptions,
  ): Promise<Result<TaxRate>> => {
    const id = reportedLikeId ?? '';
    const kind = kinds.find(({ side }) => id.startsWith(`${side}:`));
    if (kind === undefined) {
      return NO_RATE;
    }
    const place = await placeOf(ctx, kind, id);
    return place.ok
      ? await createOne(ctx, kind.source, {
          body: { id: name, taxPercent: Number(ratePercent), ...place.value },
          get: kind.get,
          options,
        })
      : place;
  };

const STATUS = { active: 'active', archived: 'inactive' } as const;

const updateIn =
  (kind: Kind) =>
  async (
    ctx: CallContext,
    key: string,
    { ratePercent, status, reportedLikeId }: TaxRateUpdate,
  ): Promise<Result<TaxRate>> => {
    const place =
      reportedLikeId === undefined
        ? ok({})
        : await placeOf(ctx, kind, reportedLikeId);
    if (!place.ok) {
      return place;
    }
    const body = given({
      taxPercent: percentTo(ratePercent),
      status: status === undefined ? undefined : STATUS[status],
      ...place.value,
    });
    return await changeOne(ctx, kind.source, { key, body, get: kind.get });
  };

/** The writes of the tax rates of both objects. */
export function taxWrites(objects: readonly TaxObject[]) {
  const kinds = objects.map(one => kindOf(one));
  return {
    create: createIn(kinds),
    update: async (
      ctx: CallContext,
      id: string,
      input: TaxRateUpdate,
    ): Promise<Result<TaxRate>> =>
      await namedGet(
        new Map(
          kinds.map(kind => [
            kind.side,
            async (own: CallContext, key: string) =>
              await updateIn(kind)(own, key, input),
          ]),
        ),
      )(ctx, id),
    delete: namedGet(
      new Map(kinds.map(kind => [kind.side, deleteOf(kind)] as const)),
    ),
  };
}
