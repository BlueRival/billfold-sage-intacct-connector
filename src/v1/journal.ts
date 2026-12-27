// Reads, creates, changes and deletes the journal entries that people make. What is mapped, and the pages it was written from, are
// in map/journal.ts. The ledger also holds an entry for every posting of the other modules, which are
// read as the documents they come from, so a list asks for the entries of the general ledger alone.
// The body of a write is in map/journal-body.ts. The state of an entry is set when it is made and cannot
// be changed, and the API has no action that reverses an entry, so there is no void.

import { JournalEntry } from '@billfold/server';
import type { JournalEntryUpdate } from '@billfold/server';
import { createError, err, ok } from '@billfold/server/connector';
import type { HandlerOf } from '@billfold/server/connector';
import { company } from './company';
import { META } from './document';
import { Entry, LEDGER_MODULE, entryFrom } from './map/journal';
import { namedSource } from './named';
import { POSTINGS } from './posting';
import { isTracked } from './map/document-body';
import { entryStart, entryTo } from './map/journal-body';
import { allOf, getOf, readsOf } from './reads';
import type { Target } from './reads';
import { changeOne, createOne, deleteOf } from './writes';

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

const get = getOf(ENTRIES);

const refused = (path: string, message: string) =>
  err(createError('unsupported', { issues: [{ path, message }] }));

/** Why the lines cannot be written. */
const linesRefused = ({
  lines = [],
}: JournalEntryUpdate): ReturnType<typeof refused> | undefined => {
  if (!lines.every(({ tracking }) => tracking.every(one => isTracked(one)))) {
    return refused('lines.tracking', 'There is no such tracking option.');
  }
  return lines.every(({ contactId: id = 'customer:1' }) =>
    /^(customer|vendor):[0-9]+$/.test(id),
  )
    ? undefined
    : refused('lines.contactId', 'There is no such contact.');
};

/** Why a change cannot be written to the entry as it is. */
function changeRefused(
  changes: JournalEntryUpdate,
  now: JournalEntry,
): ReturnType<typeof refused> | undefined {
  const { post, currency, exchangeRate, lines } = changes;
  if (post !== undefined && post !== (now.status === 'posted')) {
    return refused('post', 'An entry stays a draft or posted, as it was made.');
  }
  const isMoney = currency !== undefined || exchangeRate !== undefined;
  return isMoney && lines === undefined
    ? refused('currency', 'The currency changes only together with the lines.')
    : linesRefused(changes);
}

export const journalEntries = {
  ...readsOf(ENTRIES),
  create: async (ctx, input, options) =>
    linesRefused(input) ??
    (await createOne(ctx, ENTRIES.source, {
      body: { ...entryStart(input.post), ...entryTo({ ...input, old: [] }) },
      get,
      options,
    })),
  update: async (ctx, key, changes) => {
    const now = await get(ctx, key);
    if (!now.ok) {
      return now;
    }
    const { currency, exchangeRate, lines: old } = now.value;
    // Each line has the rate, so new lines get the one of the entry, unless the currency changes.
    const isSame = (changes.currency ?? currency) === currency;
    const kept = isSame && exchangeRate !== undefined ? { exchangeRate } : {};
    return (
      changeRefused(changes, now.value) ??
      (await changeOne(ctx, ENTRIES.source, {
        key,
        body: entryTo({ currency, ...kept, ...changes, old }),
        get,
      }))
    );
  },
  delete: deleteOf(ENTRIES),
} satisfies HandlerOf<'journal_entry'>;
