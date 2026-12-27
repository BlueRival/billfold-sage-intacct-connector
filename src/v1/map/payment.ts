// Maps payments and advances to unified payments. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Accounts receivable and Accounts
// payable, Payments and Advances, read 2026-12-27).
//
// - An advance is money that came before its document. It is a payment too, and what is left of it is the
//   amount still due of the advance.
// - A credit that is used in a payment is an allocation of the credit, and not of the payment.

import type { CurrencyCode } from '@billfold/server';
import { z } from 'zod';
import { amountsIn, sum } from './amount';
import { present } from './common';
import { partsOf } from './use';
import type { Use } from './use';

const Text = z.string().optional();

/** The names of the fields of a payment, whatever object it comes from. */
export const Paid = z.object({
  key: z.string(),
  created: Text,
  modified: Text,
  contact: z.string(),
  date: z.string(),
  state: z.string(),
  currency: Text,
  rate: Text,
  amount: z.string(),
  /** What is left of it. Without it, that is the amount less the allocations. */
  left: Text,
  /** The key of the ledger account that holds the money until it is in a bank. */
  account: Text,
  /** The id of the bank account. */
  bank: Text,
  reference: Text,
  memo: Text,
});
export type Paid = z.infer<typeof Paid>;

/** What the ids of a payment are made of. */
export interface PaidRole {
  readonly name: string;
  readonly contact: 'customer' | 'vendor';
  readonly document: 'invoice' | 'bill';
}

/** A payment with everything that was read for it. */
export interface PaidParts {
  readonly paid: Paid;
  readonly currency: CurrencyCode;
  readonly uses: readonly Use[];
  /** The key of the ledger account of its bank account. */
  readonly bankAccount: string | undefined;
}

const VOID = ['reversed', 'reversal', 'void', 'voided', 'printVoided'];

// The amount, what it was used for, and what is left.
function amountFields(
  { paid, currency, uses }: PaidParts,
  { document }: PaidRole,
): object {
  const amountOf = amountsIn(currency);
  const parts = partsOf(uses, amountOf);
  const amount = amountOf(paid.amount);
  return {
    amount,
    allocations: parts.map(part => ({
      documentType: document,
      documentId: part.documentId,
      amount: part.amount,
      date: part.date,
    })),
    unallocated:
      paid.left === undefined
        ? amount - sum(parts.map(part => part.amount))
        : amountOf(paid.left),
  };
}

/** The fields of the unified payment. */
export function paymentFrom(parts: PaidParts, role: PaidRole): object {
  const { paid, currency, bankAccount } = parts;
  return present({
    id: `${role.name}:${paid.key}`,
    createdAt: paid.created,
    updatedAt: paid.modified,
    contactId: `${role.contact}:${paid.contact}`,
    date: paid.date,
    status: VOID.includes(paid.state) ? 'void' : 'posted',
    currency,
    exchangeRate: paid.rate,
    accountId: paid.account ?? bankAccount,
    reference: paid.reference,
    memo: paid.memo,
    ...amountFields(parts, role),
  });
}
