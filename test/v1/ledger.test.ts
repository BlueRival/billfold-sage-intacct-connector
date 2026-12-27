import { LedgerQuery, RemoteId } from '@billfold/server';
import type { HttpResponse } from '@billfold/server/connector';
import { describe, expect, it } from 'vitest';
import { journalEntries } from '../../src/v1/journal';
import { ledger } from '../../src/v1/ledger';
import { callContext, mockHttp, pageOf, reply } from '../mock';

const COMPANY = reply(
  JSON.stringify({
    'ia::result': {
      name: 'Northwind',
      accounting: { baseCurrency: 'USD', firstFiscalMonth: 'january' },
    },
  }),
);
const DOWN = reply({}, 503);

const entry = (changes: object = {}) => ({
  key: '30565',
  'audit.createdDateTime': '2026-01-31T09:30:00Z',
  'audit.modifiedDateTime': '2026-01-31T10:00:00Z',
  referenceNumber: 'J-1',
  postingDate: '2026-01-31',
  description: 'Correction',
  state: 'posted',
  ...changes,
});
const posting = (changes: object = {}) => ({
  key: '1',
  'journalEntry.key': '30565',
  'journalEntry.moduleName': '2.GL',
  entryDate: '2026-01-31',
  txnType: 'debit',
  'glAccount.key': '9',
  txnAmount: '100.00',
  baseAmount: '150.00',
  'currency.txnCurrency': 'EUR',
  'currency.baseCurrency': 'USD',
  'currency.exchangeRate': 1.5,
  description: 'Bread',
  'dimensions.department.key': '11',
  ...changes,
});
const credit = (changes: object = {}) =>
  posting({ key: '2', txnType: 'credit', 'glAccount.key': '10', ...changes });

const readEntry = async (answers: readonly HttpResponse[]) => {
  const { http, sent } = mockHttp(answers);
  const id = RemoteId.parse('30565');
  return { found: await journalEntries.get(callContext(http), id), sent };
};

describe('a journal entry', () => {
  it('is in the currency of its lines', async () => {
    const { found, sent } = await readEntry([
      pageOf([entry()]),
      COMPANY,
      pageOf([
        posting({ 'dimensions.customer.key': '1' }),
        credit({ 'dimensions.vendor.key': '43' }),
      ]),
    ]);
    const tracking = [{ categoryId: 'department', optionId: 'department:11' }];
    expect(found.ok && found.value).toEqual({
      id: '30565',
      createdAt: '2026-01-31T09:30:00Z',
      updatedAt: '2026-01-31T10:00:00Z',
      number: 'J-1',
      date: '2026-01-31',
      currency: 'EUR',
      exchangeRate: '1.5',
      memo: 'Correction',
      status: 'posted',
      lines: [
        {
          id: '1',
          accountId: '9',
          side: 'debit',
          amount: 10_000,
          description: 'Bread',
          contactId: 'customer:1',
          tracking,
        },
        {
          id: '2',
          accountId: '10',
          side: 'credit',
          amount: 10_000,
          description: 'Bread',
          contactId: 'vendor:43',
          tracking,
        },
      ],
    });
    expect(sent[0]?.body).toMatchObject({
      value: {
        filters: [{ $eq: { key: '30565' } }, { $eq: { moduleName: '2.GL' } }],
      },
    });
  });

  it('with lines in several currencies is in the one of the company', async () => {
    const { found } = await readEntry([
      pageOf([entry()]),
      COMPANY,
      pageOf([
        posting(),
        credit({ txnAmount: '150.00', 'currency.txnCurrency': 'USD' }),
      ]),
    ]);
    expect(found.ok && found.value).toMatchObject({
      currency: 'USD',
      lines: [{ amount: 15_000 }, { amount: 15_000 }],
    });
    expect(found.ok && found.value).not.toHaveProperty('exchangeRate');
  });

  it('puts an amount below zero on the other side, and has no line of zero', async () => {
    const { found } = await readEntry([
      pageOf([entry()]),
      COMPANY,
      pageOf([
        posting({ txnAmount: '-100.00' }),
        credit({ txnAmount: '-100.00' }),
        posting({ key: '3', txnAmount: '0.00' }),
      ]),
    ]);
    expect(
      found.ok && found.value.lines.map(line => [line.id, line.side]),
    ).toEqual([
      ['1', 'credit'],
      ['2', 'debit'],
    ]);
  });

  it.each([
    ['reversed', 'posted'],
    ['submitted', 'draft'],
  ])('that is %s has the status %s', async (state, status) => {
    const { found } = await readEntry([
      pageOf([entry({ state })]),
      COMPANY,
      pageOf([]),
    ]);
    expect(found.ok && found.value.status).toBe(status);
  });

  it.each([
    ['the company', [pageOf([entry()]), DOWN], 'unavailable'],
    ['its lines', [pageOf([entry()]), COMPANY, DOWN], 'unavailable'],
    ['itself', [pageOf([])], 'not_found'],
  ])('fails without %s', async (_name, answers, code) => {
    const { found } = await readEntry(answers);
    expect(found.ok ? '' : found.error.code).toBe(code);
  });
});

const readLedger = async (
  answers: readonly HttpResponse[],
  more: object = {},
) => {
  const { http, sent } = mockHttp(answers);
  const query = LedgerQuery.parse({
    from: '2026-01-01',
    to: '2026-01-31',
    ...more,
  });
  return { found: await ledger.list(callContext(http), query), sent };
};

describe('the ledger', () => {
  const JOURNALS = [pageOf([{ key: '4' }]), pageOf([{ key: '35' }])];
  it('has the lines of every module, in both currencies', async () => {
    const { found } = await readLedger([
      COMPANY,
      ...JOURNALS,
      pageOf([
        posting(),
        credit({
          'journalEntry.moduleName': '4.AR',
          'currency.txnCurrency': null,
          'currency.baseCurrency': null,
          txnAmount: '150.00',
        }),
      ]),
    ]);
    expect(found.ok && found.value.items).toMatchObject([
      {
        id: '1',
        sourceType: 'journal_entry',
        sourceId: '30565',
        side: 'debit',
        amount: 10_000,
        currency: 'EUR',
        homeAmount: 15_000,
      },
      { id: '2', sourceType: 'other', side: 'credit', currency: 'USD' },
    ]);
  });

  it('asks for the posted lines of the accrual book', async () => {
    const { sent } = await readLedger([COMPANY, ...JOURNALS, pageOf([])], {
      accountIds: ['9'],
      pageSize: 50,
    });
    expect(sent[1]?.body).toMatchObject({
      value: {
        object: 'general-ledger/journal',
        filters: [{ $in: { bookType: ['accrual', 'cashAndAccrual'] } }],
      },
    });
    expect(sent[3]?.body).toMatchObject({
      value: {
        size: 50,
        filters: [
          { $gte: { entryDate: '2026-01-01' } },
          { $lte: { entryDate: '2026-01-31' } },
          { $notIn: {} },
          { $in: { 'journalEntry.glJournal.key': ['4', '35'] } },
          { $in: { 'glAccount.key': ['9'] } },
        ],
      },
    });
  });

  it.each([
    ['the company', [DOWN], 'unavailable'],
    ['the journals', [COMPANY, DOWN], 'unavailable'],
    ['the lines', [COMPANY, ...JOURNALS, DOWN], 'unavailable'],
    [
      'an amount in the currency of the company',
      [
        COMPANY,
        ...JOURNALS,
        pageOf([posting({ 'currency.baseCurrency': 'GBP' })]),
      ],
      'response_invalid',
    ],
  ])('fails without %s', async (_name, answers, code) => {
    const { found } = await readLedger(answers);
    expect(found.ok ? '' : found.error.code).toBe(code);
  });
});
