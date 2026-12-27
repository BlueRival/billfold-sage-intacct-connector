// Maps journal entries and their lines. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (General ledger, Journal entries and
// Journal entry lines, read 2026-12-27).
//
// - An entry has no currency of its own, and each line can be in another one. Lines of one currency give
//   the entry that currency. Otherwise the entry is in the currency of the company, from the base amount
//   of each line.
// - Reversing an entry posts a second one, on its own date, and the first stays in the ledger. So a
//   reversed entry is still posted.
// - The amount is absolute and `txnType` is the side. An amount below zero would be on the other side.
//   A line of zero moves nothing, and the unified journal line has none.

import { CurrencyCode } from '@billfold/server';
import type { Side } from '@billfold/server';
import { z } from 'zod';
import { amountsIn } from './amount';
import { present } from './common';
import { trackingOf } from './document';

const Text = z.string().optional();

export const Entry = z.object({
  key: z.string(),
  created: Text,
  modified: Text,
  number: Text,
  date: z.string(),
  memo: Text,
  state: z.string(),
});
export type Entry = z.infer<typeof Entry>;

export const Posting = z.object({
  key: z.string(),
  entry: z.string(),
  module: Text,
  date: z.string(),
  side: z.enum(['debit', 'credit']),
  account: z.string(),
  amount: z.string(),
  baseAmount: z.string(),
  currency: CurrencyCode.optional(),
  baseCurrency: CurrencyCode.optional(),
  rate: Text,
  description: Text,
  customer: Text,
  vendor: Text,
  department: Text,
  location: Text,
  class: Text,
  project: Text,
});
export type Posting = z.infer<typeof Posting>;

/** Entries that a person made. The other modules post their own. */
export const LEDGER_MODULE = '2.GL';

const sideOf = (side: Side, amount: number): Side => {
  if (amount >= 0) {
    return side;
  }
  return side === 'debit' ? 'credit' : 'debit';
};

/** The customer or the vendor that a line names. */
function contactOf({ customer, vendor }: Posting): string | undefined {
  if (customer !== undefined) {
    return `customer:${customer}`;
  }
  return vendor === undefined ? undefined : `vendor:${vendor}`;
}

/** What a journal line and a ledger line have in common. */
const shared = (line: Posting): object => ({
  id: line.key,
  accountId: line.account,
  description: line.description,
  contactId: contactOf(line),
  tracking: trackingOf(line),
});

/** The amounts of a line in one currency: its own, or the one of the company. */
interface Money {
  readonly currency: CurrencyCode;
  readonly field: 'amount' | 'baseAmount';
  readonly rate: string | undefined;
}

function moneyOf(lines: readonly Posting[], home: CurrencyCode): Money {
  const [first] = lines;
  const currency = first?.currency;
  return currency === undefined ||
    currency === home ||
    lines.some(line => line.currency !== currency)
    ? { currency: home, field: 'baseAmount', rate: undefined }
    : { currency, field: 'amount', rate: first?.rate };
}

const linesIn = (
  { currency, field }: Money,
  lines: readonly Posting[],
): readonly object[] => {
  const read = amountsIn(currency);
  return lines
    .map(line => ({ line, amount: read(line[field]) }))
    .filter(({ amount }) => amount !== 0)
    .map(({ line, amount }) =>
      present({
        ...shared(line),
        side: sideOf(line.side, amount),
        amount: Math.abs(amount),
      }),
    );
};

const POSTED = ['posted', 'reversalPending', 'reversed'];

/** The fields of the unified journal entry. */
export function entryFrom(
  entry: Entry,
  lines: readonly Posting[],
  home: CurrencyCode,
): object {
  const money = moneyOf(lines, home);
  return present({
    id: entry.key,
    createdAt: entry.created,
    updatedAt: entry.modified,
    number: entry.number,
    date: entry.date,
    currency: money.currency,
    exchangeRate: money.rate,
    memo: entry.memo,
    status: POSTED.includes(entry.state) ? 'posted' : 'draft',
    lines: linesIn(money, lines),
  });
}

/** The fields of the unified ledger line. */
export function ledgerLineFrom(line: Posting, home: CurrencyCode): object {
  const { currency = home } = line;
  const homeAmount = amountsIn(home)(line.baseAmount);
  const isEntry = line.module === LEDGER_MODULE;
  return present({
    ...shared(line),
    sourceType: isEntry ? 'journal_entry' : 'other',
    sourceId: isEntry ? line.entry : undefined,
    date: line.date,
    side: sideOf(line.side, homeAmount),
    amount: Math.abs(amountsIn(currency)(line.amount)),
    currency,
    homeAmount: Math.abs(homeAmount),
  });
}
