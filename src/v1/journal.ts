// Reads the journal entries that people make. What is mapped, and the pages it was written from, are
// in map/journal.ts. The ledger also holds an entry for every posting of the other modules, which are
// read as the documents they come from, so a list asks for the entries of the general ledger alone.

import { JournalEntry } from '@billfold/server';
import { ok } from '@billfold/server/connector';
import { company } from './company';
import { META } from './document';
import { Entry, LEDGER_MODULE, entryFrom } from './map/journal';
import { namedSource } from './named';
import { POSTINGS } from './posting';
import { allOf, readsOf } from './reads';
import type { Target } from './reads';

const ENTRIES: Target<Entry, JournalEntry> = {
  source: namedSource(
    { object: 'general-ledger/journal-entry', type: 'journal_entry' },
    {
      ...META,
      number: 'referenceNumber',
      date: 'postingDate',
      memo: 'description',
      state: 'state',
    },
    Entry,
  ),
  only: [{ $eq: { moduleName: LEDGER_MODULE } }],
  filtersOf: () => [],
  complete: async (ctx, entries) => {
    if (entries.length === 0) {
      return ok([]);
    }
    const found = await company.get(ctx);
    if (!found.ok) {
      return found;
    }
    const lines = await allOf(ctx, POSTINGS, [
      { $in: { 'journalEntry.key': entries.map(({ key }) => key) } },
    ]);
    return lines.ok
      ? ok(
          entries.map(
            entry =>
              JournalEntry.safeParse(
                entryFrom(
                  entry,
                  lines.value.filter(line => line.entry === entry.key),
                  found.value.homeCurrency,
                ),
              ).data,
          ),
        )
      : lines;
  },
};

export const journalEntries = readsOf(ENTRIES);
