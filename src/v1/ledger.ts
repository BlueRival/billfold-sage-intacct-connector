// Reads the general ledger: every line of every posted entry, whatever module made it. What is mapped,
// and the pages it was written from, are in map/journal.ts, with (General ledger, Journals and
// Adjustment journals, read 2026-12-27) for the books. A company can have books beside the main one, for
// example for tax or for another standard, and their journals are other objects. So only the lines of
// the journals and the adjustment journals of the accrual book are read. A journal that is both cash and
// accrual counts.

import { LedgerLine } from '@billfold/server';
import type { CurrencyCode, LedgerQuery } from '@billfold/server';
import { ok } from '@billfold/server/connector';
import type {
  CallContext,
  LedgerHandler,
  Result,
} from '@billfold/server/connector';
import { z } from 'zod';
import { company } from './company';
import type { Mapped } from './map/common';
import { ledgerLineFrom } from './map/journal';
import type { Posting } from './map/journal';
import { POSTINGS } from './posting';
import { allOf, listOf, mapped, pageOf } from './reads';
import type { Filter, Part, Source } from './reads';

const Journal = z.object({ key: z.string() });
type Journal = z.infer<typeof Journal>;

const JOURNALS = [
  'general-ledger/journal',
  'general-ledger/adjustment-journal',
].map((object): Source<Journal> => ({
  object,
  type: 'journal',
  fields: ['key'],
  schema: Journal,
}));
const ACCRUAL: readonly Filter[] = [
  { $in: { bookType: ['accrual', 'cashAndAccrual'] } },
];

const NOT_POSTED = [
  'draft',
  'submitted',
  'partiallyApproved',
  'approved',
  'declined',
];

/** The keys of the journals of the accrual book. */
async function journalKeys(
  ctx: CallContext,
): Promise<Result<readonly string[]>> {
  const keys: string[] = [];
  for (const source of JOURNALS) {
    const found = await allOf(ctx, source, ACCRUAL);
    if (!found.ok) {
      return found;
    }
    keys.push(...found.value.map(({ key }) => key));
  }
  return ok(keys);
}

const filtersOf = (
  { from, to, accountIds }: LedgerQuery,
  journals: readonly string[],
): readonly Filter[] => [
  { $gte: { entryDate: from } },
  { $lte: { entryDate: to } },
  { $notIn: { state: NOT_POSTED } },
  { $in: { 'journalEntry.glJournal.key': journals } },
  ...(accountIds === undefined
    ? []
    : [{ $in: { 'glAccount.key': accountIds } }]),
];

/** A line whose base currency is not the one of the company has no amount in the home currency. */
const lineFrom = (line: Posting, home: CurrencyCode): Mapped<LedgerLine> =>
  (line.baseCurrency ?? home) === home
    ? LedgerLine.safeParse(ledgerLineFrom(line, home)).data
    : undefined;

const PAGE = 4000;

const LINES: Part<LedgerLine, LedgerQuery> = {
  read: async (ctx, query, start) => {
    const found = await company.get(ctx);
    if (!found.ok) {
      return found;
    }
    const journals = await journalKeys(ctx);
    if (!journals.ok) {
      return journals;
    }
    const page = await pageOf(ctx, POSTINGS, {
      start,
      size: query.pageSize ?? PAGE,
      filters: filtersOf(query, journals.value),
    });
    if (!page.ok) {
      return page;
    }
    const records = mapped(
      page.value.records.map(line => lineFrom(line, found.value.homeCurrency)),
    );
    return records.ok
      ? ok({ records: records.value, next: page.value.next })
      : records;
  },
};

export const ledger: LedgerHandler = { list: listOf([LINES]) };
