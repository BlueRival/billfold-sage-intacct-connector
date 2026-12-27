// The currency of a record. The manual gives the currency of a transaction "for multi-currency
// companies", so a record of another company may name none, and has the currency of the company.

import { CurrencyCode } from '@billfold/server';
import { ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import { company } from './company';

interface Named {
  readonly currency?: string | undefined;
}
type CurrencyOf = (record: Named) => CurrencyCode | undefined;

const codeOf = (text: string): CurrencyCode | undefined =>
  CurrencyCode.safeParse(text).data;

/** The currency of each record. The one of the company is read only when a record names none. */
export async function currenciesOf(
  ctx: CallContext,
  records: readonly Named[],
): Promise<Result<CurrencyOf>> {
  if (records.every(({ currency }) => currency !== undefined)) {
    return ok(({ currency = '' }) => codeOf(currency));
  }
  const found = await company.get(ctx);
  return found.ok
    ? ok(({ currency = found.value.homeCurrency }) => codeOf(currency))
    : found;
}
