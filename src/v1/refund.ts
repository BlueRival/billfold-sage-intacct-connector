// Reads, creates and voids the refunds of customers. What is mapped, and the pages it was written from, are in
// map/refund.ts.
// - A refund that is a draft is not in the books, so it is not read.
// - A refund goes to a contact of the customer. The unified refund names none, so it is the one that the
//   customer is billed at, else the customer's own.
// - The API wants a payment method. `eft` is the one for money that was already paid by a bank, as in
//   payment-writes.ts.
// - The definitions have no refund of a vendor.

import { Refund } from '@billfold/server';
import type { CreateOptions, RefundCreate } from '@billfold/server';
import { createError, err, ok } from '@billfold/server/connector';
import type {
  CallContext,
  HandlerOf,
  Result,
} from '@billfold/server/connector';
import { z } from 'zod';
import { ledgerAccountsOf } from './bank';
import { currenciesOf } from './currency';
import { META } from './document';
import { sum } from './map/amount';
import { given } from './map/body';
import type { Body } from './map/body';
import { refTo } from './map/document-body';
import { RefundDetail, Refunded, detailsTo, refundFrom } from './map/refund';
import { namedSource } from './named';
import { holderOf, takeBack } from './payment-writes';
import { allOf, getOf, readsOf } from './reads';
import type { Target } from './reads';
import { contactIdOf } from './references';
import { createOne } from './writes';

const SOURCE = namedSource(
  { object: 'accounts-receivable/customer-refund', type: 'refund' },
  {
    ...META,
    contact: 'customer.key',
    date: 'refundDate',
    state: 'state',
    currency: 'txnCurrency.currency',
    rate: 'exchangeRate.rate',
    amount: 'txnCurrency.refundAmount',
    bank: 'financialEntity.id',
    reference: 'documentNumber',
    memo: 'description',
  },
  Refunded,
);

const DETAILS = namedSource(
  {
    object: 'accounts-receivable/customer-refund-detail',
    type: 'refund_detail',
  },
  {
    key: 'key',
    refund: 'customerRefund.key',
    advance: 'arAdvance.key',
    adjustment: 'arAdjustment.key',
    invoice: 'negativeInvoice.key',
    amount: 'txnRefundAmount',
  },
  RefundDetail,
);

interface Rest {
  readonly details: readonly RefundDetail[];
  readonly banks: ReadonlyMap<string, string | undefined>;
}

/** Everything else that a page of refunds needs. */
async function restOf(
  ctx: CallContext,
  page: readonly Refunded[],
): Promise<Result<Rest>> {
  const details = await allOf(ctx, DETAILS, [
    { $in: { 'customerRefund.key': page.map(({ key }) => key) } },
  ]);
  if (!details.ok) {
    return details;
  }
  const banks = await ledgerAccountsOf(
    ctx,
    new Set(page.flatMap(({ bank }) => (bank === undefined ? [] : [bank]))),
  );
  return banks.ok ? ok({ details: details.value, banks: banks.value }) : banks;
}

const TARGET: Target<Refunded, Refund> = {
  source: SOURCE,
  only: [{ $in: { state: ['posted', 'voided'] } }],
  filtersOf: () => [],
  complete: async (ctx, page) => {
    if (page.length === 0) {
      return ok([]);
    }
    const currencies = await currenciesOf(ctx, page);
    if (!currencies.ok) {
      return currencies;
    }
    const rest = await restOf(ctx, page);
    if (!rest.ok) {
      return rest;
    }
    const { details, banks } = rest.value;
    return ok(
      page.map(refund => {
        const currency = currencies.value(refund);
        return currency === undefined
          ? undefined
          : Refund.safeParse(
              refundFrom({
                refund,
                currency,
                details: details.filter(one => one.refund === refund.key),
                account: banks.get(refund.bank ?? ''),
              }),
            ).data;
      }),
    );
  },
};

const PayTo = z.object({
  billTo: z.string().optional(),
  own: z.string().optional(),
});
const CUSTOMERS = namedSource(
  { object: 'accounts-receivable/customer', type: 'reference' },
  { billTo: 'contacts.billTo.key', own: 'contacts.default.key' },
  PayTo,
);

/** The key of the contact that a customer is paid at. */
async function payToOf(
  ctx: CallContext,
  id: string,
): Promise<Result<string | undefined>> {
  const found = await allOf(ctx, CUSTOMERS, [{ $eq: { id } }]);
  return found.ok ? ok(found.value[0]?.billTo ?? found.value[0]?.own) : found;
}

/** What a new refund pays back, for its whole amount. */
function paidBack(input: RefundCreate): Result<readonly Body[]> {
  const details = detailsTo(input);
  const total = sum(input.allocations.map(({ amount }) => amount));
  return details === undefined || total !== input.amount
    ? err(
        createError('unsupported', {
          issues: [
            {
              path: 'allocations',
              message:
                'A refund names the credits and advances that it pays back, for its whole amount.',
            },
          ],
        }),
      )
    : ok(details);
}

/** The customer, the contact and the bank account of a new refund. */
async function partiesOf(
  ctx: CallContext,
  { contactId, accountId }: RefundCreate,
): Promise<Result<Body>> {
  const customer = await contactIdOf(ctx, 'customer', contactId);
  if (!customer.ok) {
    return customer;
  }
  const payTo = await payToOf(ctx, customer.value);
  if (!payTo.ok) {
    return payTo;
  }
  const holder = await holderOf(ctx, accountId, false);
  return holder.ok
    ? ok(
        given({
          customer: { id: customer.value },
          payTo: refTo('key', payTo.value),
          financialEntity: refTo('id', holder.value.bank),
        }),
      )
    : holder;
}

async function create(
  ctx: CallContext,
  input: RefundCreate,
  options?: CreateOptions,
): Promise<Result<Refund>> {
  const details = paidBack(input);
  if (!details.ok) {
    return details;
  }
  const parties = await partiesOf(ctx, input);
  if (!parties.ok) {
    return parties;
  }
  const body = given({
    ...parties.value,
    paymentMethod: 'eft',
    refundDate: input.date,
    documentNumber: input.reference,
    description: input.memo,
    txnCurrency: { currency: input.currency },
    refundDetails: details.value,
    state: 'posted',
  });
  return await createOne(ctx, SOURCE, { body, get: getOf(TARGET), options });
}

export const refunds = {
  ...readsOf(TARGET),
  create,
  void: takeBack({
    source: SOURCE,
    reversal: 'reversedDate',
    get: getOf(TARGET),
  }),
} satisfies HandlerOf<'refund'>;
