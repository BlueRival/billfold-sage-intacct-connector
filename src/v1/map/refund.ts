// Maps customer refunds to unified refunds, and back. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Accounts receivable, Customer refunds and
// Customer refund details, read 2026-12-27).
// - A detail names what is paid back: an advance, an adjustment, an invoice below zero or an overpayment. There
//   is one detail for each line of it.
// - An overpayment has a key of its own, and the definition does not say how it leads to the payment that it
//   came with. So that part of a refund is what the refund leaves open.

import type { CurrencyCode } from '@billfold/server';
import { fromMinorUnits } from '@billfold/server';
import type { RefundCreate } from '@billfold/server';
import { z } from 'zod';
import { amountsIn, sum } from './amount';
import type { Body } from './body';
import { present } from './common';
import { keyIn } from './document-body';

const Text = z.string().optional();

export const Refunded = z.object({
  key: z.string(),
  created: Text,
  modified: Text,
  contact: z.string(),
  date: z.string(),
  state: z.string(),
  currency: Text,
  rate: Text,
  amount: z.string(),
  bank: Text,
  reference: Text,
  memo: Text,
});
export type Refunded = z.infer<typeof Refunded>;

export const RefundDetail = z.object({
  key: z.string(),
  refund: z.string(),
  advance: Text,
  adjustment: Text,
  invoice: Text,
  amount: z.string(),
});
export type RefundDetail = z.infer<typeof RefundDetail>;

/** The field of a detail for each kind of record, by what the unified id of the record starts with. */
const FIELDS = {
  advance: { type: 'payment', field: 'arAdvance' },
  adjustment: { type: 'credit_note', field: 'arAdjustment' },
  invoice: { type: 'credit_note', field: 'negativeInvoice' },
} as const;
const NAMES = ['advance', 'adjustment', 'invoice'] as const;

/** A refund with everything that was read for it. */
export interface RefundParts {
  readonly refund: Refunded;
  readonly currency: CurrencyCode;
  readonly details: readonly RefundDetail[];
  /** The key of the ledger account of its bank account. */
  readonly account: string | undefined;
}

/** One allocation for each record that is paid back, whatever the number of its lines. */
function allocationsOf({ details, currency }: RefundParts) {
  const amountOf = amountsIn(currency);
  return NAMES.flatMap(name => {
    const totals = new Map<string, number>();
    for (const { [name]: key, amount } of details) {
      if (key !== undefined) {
        totals.set(key, (totals.get(key) ?? 0) + Math.abs(amountOf(amount)));
      }
    }
    return Array.from(totals, ([key, amount]) => ({
      documentType: FIELDS[name].type,
      documentId: `${name}:${key}`,
      amount,
    }));
  });
}

/** The fields of the unified refund. */
export function refundFrom(parts: RefundParts): object {
  const { refund, currency, account } = parts;
  const amount = amountsIn(currency)(refund.amount);
  const allocations = allocationsOf(parts);
  return present({
    id: refund.key,
    createdAt: refund.created,
    updatedAt: refund.modified,
    contactId: `customer:${refund.contact}`,
    date: refund.date,
    status: refund.state === 'voided' ? 'void' : 'posted',
    currency,
    exchangeRate: refund.rate,
    amount,
    accountId: account,
    reference: refund.reference,
    memo: refund.memo,
    allocations,
    unallocated: amount - sum(allocations.map(one => one.amount)),
  });
}

/** The details of a new refund, or nothing when one of them names a record that cannot be paid back. */
export function detailsTo({
  allocations,
  currency,
}: RefundCreate): readonly Body[] | undefined {
  const details = allocations.flatMap(
    ({ documentType, documentId, amount }) => {
      const name = NAMES.find(one => documentId.startsWith(`${one}:`));
      const text = fromMinorUnits(amount, currency);
      return name === undefined ||
        FIELDS[name].type !== documentType ||
        !text.ok
        ? []
        : [
            {
              [FIELDS[name].field]: { key: keyIn(documentId) },
              txnRefundAmount: text.value,
            },
          ];
    },
  );
  return details.length === allocations.length ? details : undefined;
}
