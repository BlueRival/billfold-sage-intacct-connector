// Reads the payments and the advances of receivables and of payables. What is mapped, and the pages it
// was written from, are in map/payment.ts. What a page of payments was used for is read with one more
// query, and the ledger accounts of their bank accounts with up to three. The id says which object a
// payment comes from: `payment:<key>` or `advance:<key>`. A payment that is a draft or waits for approval
// is not in the books, and the unified model has no status for it, so it is not read.

import { ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import type { z } from 'zod';
import { ledgerAccountsOf } from './bank';
import { currenciesOf } from './currency';
import type { Mapped } from './map/common';
import { paymentFrom } from './map/payment';
import type { Paid, PaidParts, PaidRole } from './map/payment';
import type { Use } from './map/use';
import { namedReads } from './reads';
import type { Reads, Source, Target } from './reads';
import { usesOf } from './use';
import type { Uses } from './use';

/** One object that holds payments. */
export interface PaidKind {
  readonly source: Source<Paid>;
  /** The states of the payments that are in the books or were taken back. */
  readonly states: readonly string[];
  readonly uses: Uses;
  readonly role: PaidRole;
}

interface Rest {
  readonly uses: readonly Use[];
  readonly banks: ReadonlyMap<string, string | undefined>;
  readonly currencyOf: (paid: Paid) => PaidParts['currency'] | undefined;
}

/** Everything else that a page of payments needs. */
async function restOf(
  ctx: CallContext,
  kind: PaidKind,
  page: readonly Paid[],
): Promise<Result<Rest>> {
  const currencies = await currenciesOf(ctx, page);
  if (!currencies.ok) {
    return currencies;
  }
  const uses = await usesOf(ctx, kind.uses, page);
  if (!uses.ok) {
    return uses;
  }
  const banks = await ledgerAccountsOf(
    ctx,
    new Set(
      page.flatMap(({ account, bank }) =>
        account !== undefined || bank === undefined ? [] : [bank],
      ),
    ),
  );
  return banks.ok
    ? ok({
        uses: uses.value,
        banks: banks.value,
        currencyOf: currencies.value,
      })
    : banks;
}

const mapWith =
  <R>(
    { uses, banks, currencyOf }: Rest,
    role: PaidRole,
    schema: z.ZodType<R>,
  ) =>
  (paid: Paid): Mapped<R> => {
    const currency = currencyOf(paid);
    return currency === undefined
      ? undefined
      : schema.safeParse(
          paymentFrom(
            {
              paid,
              currency,
              uses: uses.filter(({ by }) => by === paid.key),
              bankAccount: banks.get(paid.bank ?? ''),
            },
            role,
          ),
        ).data;
  };

const targetOf = <R>(
  kind: PaidKind,
  schema: z.ZodType<R>,
): Target<Paid, R> => ({
  source: kind.source,
  only: [{ $in: { state: kind.states } }],
  filtersOf: () => [],
  complete: async (ctx, page) => {
    if (page.length === 0) {
      return ok([]);
    }
    const rest = await restOf(ctx, kind, page);
    return rest.ok
      ? ok(page.map(mapWith(rest.value, kind.role, schema)))
      : rest;
  },
});

export const paymentsOf = <R>(
  kinds: readonly PaidKind[],
  schema: z.ZodType<R>,
): Reads<R> =>
  namedReads(kinds.map(kind => [kind.role.name, targetOf(kind, schema)]));
