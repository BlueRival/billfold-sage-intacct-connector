// Reads what a write has to name and a unified id does not hold. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Customers, Vendors, Order entry
// tax details and Purchasing tax details, read 2026-12-27).

import { createError, err, ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import { z } from 'zod';
import { keyIn } from './map/document-body';
import { KEY, allOf } from './reads';
import type { Source } from './reads';

const Named = z.object({ key: z.string(), id: z.string() });
const CONTACTS = {
  customer: 'accounts-receivable/customer',
  vendor: 'accounts-payable/vendor',
} as const;

const Solved = z.object({ key: z.string(), 'taxSolution.key': z.string() });
const DETAILS = {
  sales: 'tax/order-entry-tax-detail',
  purchases: 'tax/purchasing-tax-detail',
} as const;

const sourceOf = <V>(
  object: string,
  type: string,
  schema: z.ZodObject<z.ZodRawShape> & z.ZodType<V>,
): Source<V> => ({ object, type, fields: Object.keys(schema.shape), schema });

const rejected = (path: string, message: string) =>
  err(
    createError('rejected', { reason: 'other', issues: [{ path, message }] }),
  );

/** The id of the record of an object with this key, or nothing when there is none. */
export async function idOf(
  ctx: CallContext,
  object: string,
  key: string,
): Promise<Result<string | undefined>> {
  const found = await allOf(ctx, sourceOf(object, 'reference', Named), [
    { $eq: { key } },
  ]);
  return found.ok ? ok(found.value[0]?.id) : found;
}

/** The id of the customer or vendor that a unified contact id holds the key of. */
export async function contactIdOf(
  ctx: CallContext,
  role: keyof typeof CONTACTS,
  contactId: string,
): Promise<Result<string>> {
  const missing = rejected('contactId', `There is no such ${role}.`);
  const key = keyIn(contactId);
  if (contactId !== `${role}:${key}` || !KEY.test(key)) {
    return missing;
  }
  const found = await idOf(ctx, CONTACTS[role], key);
  if (!found.ok) {
    return found;
  }
  return found.value === undefined ? missing : ok(found.value);
}

/** The key of the one tax solution that all these tax rates belong to, or nothing for no rates. */
export async function taxSolutionOf(
  ctx: CallContext,
  side: keyof typeof DETAILS,
  taxRateIds: readonly string[],
): Promise<Result<string | undefined>> {
  const keys = [...new Set(taxRateIds.map(id => keyIn(id)))];
  if (keys.length === 0) {
    return ok(undefined);
  }
  const missing = rejected(
    'lines.taxRateId',
    `There is no such rate for ${side}.`,
  );
  if (taxRateIds.some(id => id !== `${side}:${keyIn(id)}`)) {
    return missing;
  }
  const found = await allOf(ctx, sourceOf(DETAILS[side], 'tax_rate', Solved), [
    { $in: { key: keys } },
  ]);
  if (!found.ok) {
    return found;
  }
  const solutions = new Set(found.value.map(one => one['taxSolution.key']));
  if (found.value.length < keys.length) {
    return missing;
  }
  return solutions.size === 1
    ? ok([...solutions][0])
    : rejected('lines.taxRateId', 'The rates belong to different tax systems.');
}
