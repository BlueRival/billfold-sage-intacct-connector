// The lines of the general ledger, which journal entries and ledger lines are both made of. The pages
// this was written from are in map/journal.ts.

import { TRACKED } from './dimensions';
import { Posting } from './map/journal';
import { namedSource } from './named';

export const POSTINGS = namedSource(
  { object: 'general-ledger/journal-entry-line', type: 'journal_entry_line' },
  {
    ...TRACKED,
    key: 'key',
    entry: 'journalEntry.key',
    module: 'journalEntry.moduleName',
    date: 'entryDate',
    side: 'txnType',
    account: 'glAccount.key',
    amount: 'txnAmount',
    baseAmount: 'baseAmount',
    currency: 'currency.txnCurrency',
    baseCurrency: 'currency.baseCurrency',
    rate: 'currency.exchangeRate',
    description: 'description',
    customer: 'dimensions.customer.key',
    vendor: 'dimensions.vendor.key',
  },
  Posting,
);
