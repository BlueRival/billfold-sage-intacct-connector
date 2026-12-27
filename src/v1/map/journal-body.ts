// The body of a write of a journal entry. Written from the same pages as journal.ts.
// - The API needs a journal, and the unified entry names none. `GJ` is the general journal.
// - The currency and the exchange rate belong to each line.
// - A customer or vendor is a dimension of a line.

import { fromMinorUnits } from '@billfold/server';
import type {
  CurrencyCode,
  JournalEntryCreate,
  JournalEntryUpdate,
} from '@billfold/server';
import { given, group } from './body';
import type { Body } from './body';
import { keyIn, rateTo, trackingTo, withoutLine } from './document-body';

type Line = JournalEntryCreate['lines'][number];

/** The fields to write, with the currency of the lines, and the lines that they replace. */
export type EntryFields = JournalEntryUpdate & {
  readonly currency: CurrencyCode;
  readonly old: readonly { readonly id?: string }[];
};

const contactTo = (id: string | undefined): Body =>
  id === undefined
    ? {}
    : { [id.slice(0, id.indexOf(':'))]: { key: keyIn(id) } };

const lineTo =
  ({ currency, exchangeRate }: EntryFields) =>
  (line: Line): Body => {
    const amount = fromMinorUnits(line.amount, currency);
    return given({
      txnType: line.side,
      txnAmount: amount.ok ? amount.value : '',
      glAccount: { key: line.accountId },
      description: line.description,
      currency: given({
        txnCurrency: currency,
        exchangeRate: rateTo(exchangeRate),
      }),
      dimensions: group({
        ...trackingTo(line.tracking),
        ...contactTo(line.contactId),
      }),
    });
  };

export const entryTo = (fields: EntryFields): Body =>
  given({
    referenceNumber: fields.number,
    postingDate: fields.date,
    description: fields.memo,
    lines:
      fields.lines === undefined
        ? undefined
        : [
            ...fields.old.map(line => withoutLine(line)),
            ...fields.lines.map(lineTo(fields)),
          ],
  });

/** The journal and the state of a new entry. */
export const entryStart = (post: boolean): Body => ({
  glJournal: { id: 'GJ' },
  state: post ? 'posted' : 'draft',
});
