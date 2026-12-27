import {
  BillPaymentCreate,
  JournalEntryCreate,
  JournalEntryUpdate,
  PaymentCreate,
  RemoteId,
} from '@billfold/server';
import type { Result } from '@billfold/server';
import type { HttpResponse } from '@billfold/server/connector';
import { describe, expect, it } from 'vitest';
import { journalEntries } from '../../src/v1/journal';
import { billPayments } from '../../src/v1/paid';
import { payments } from '../../src/v1/received';
import { callContext, mockHttp, pageOf, reply } from '../mock';

const DOWN = reply({}, 503);
const NONE = pageOf([]);
const CONTACT = pageOf([{ key: '1', id: 'C-1' }]);
const BANK = pageOf([{ id: 'BOA', 'accounting.glAccount.key': '9' }]);

const codeOf = <T>(found: Result<T>): string =>
  found.ok ? '' : found.error.code;
const bodies = (sent: ReturnType<typeof mockHttp>['sent']) =>
  sent.map(({ url, body }) => [
    url.replace('https://api.intacct.com/ia/api/v1/', ''),
    body?.kind === 'json' ? body.value : undefined,
  ]);

const FIELDS = {
  date: '2026-01-02',
  currency: 'USD',
  amount: 6000,
  accountId: '9',
};
const invoice = (documentId: string, amount: number) => ({
  documentType: 'invoice',
  documentId,
  amount,
});
const credit = (documentId: string, amount: number) => ({
  documentType: 'credit_note',
  documentId,
  amount,
});

const receive = async (changes: object, answers: readonly HttpResponse[]) => {
  const { http, sent } = mockHttp(answers);
  const input = PaymentCreate.parse({
    ...FIELDS,
    contactId: 'customer:1',
    allocations: [invoice('invoice:292', 6000)],
    ...changes,
  });
  return { found: await payments.create(callContext(http), input, {}), sent };
};
const pay = async (changes: object, answers: readonly HttpResponse[]) => {
  const { http, sent } = mockHttp(answers);
  const input = BillPaymentCreate.parse({
    ...FIELDS,
    contactId: 'vendor:1',
    allocations: [
      { documentType: 'bill', documentId: 'bill:301', amount: 6000 },
    ],
    ...changes,
  });
  const found = await billPayments.create(callContext(http), input, {});
  return { found, sent };
};

describe('a new payment', () => {
  it('gives the credits to the documents in order, and money pays the rest', async () => {
    const { sent } = await receive(
      {
        amount: 5000,
        allocations: [
          invoice('invoice:1', 4000),
          credit('adjustment:7', 5000),
          invoice('adjustment:2', 5000),
          credit('invoice:8', 500),
        ],
      },
      [CONTACT, BANK, DOWN],
    );
    expect(bodies(sent)[2]?.[1]).toMatchObject({
      overPaymentAmount: '15.00',
      paymentDetails: [
        {
          arInvoice: { key: '1' },
          arAdjustment: { key: '7' },
          txnCurrency: { adjustmentAmount: '40.00' },
        },
        {
          positiveAdjustment: { key: '2' },
          arAdjustment: { key: '7' },
          txnCurrency: { adjustmentAmount: '10.00' },
        },
        {
          positiveAdjustment: { key: '2' },
          negativeInvoice: { key: '8' },
          txnCurrency: { negativeInvoiceAmount: '5.00' },
        },
        {
          positiveAdjustment: { key: '2' },
          txnCurrency: { paymentAmount: '35.00' },
        },
      ],
    });
  });

  it('waits in an account that no bank account has', async () => {
    const { sent } = await receive({}, [
      CONTACT,
      NONE,
      NONE,
      NONE,
      pageOf([{ key: '9', id: '1501' }]),
      DOWN,
    ]);
    expect(bodies(sent)[5]?.[1]).toMatchObject({
      undepositedGLAccount: { id: '1501' },
    });
  });

  it.each([
    ['no document', { allocations: [] }, [], 'unsupported'],
    [
      'an unknown kind of document',
      { allocations: [invoice('bill:1', 6000)] },
      [],
      'unsupported',
    ],
    [
      'an unknown kind of credit',
      { allocations: [invoice('invoice:1', 6000), credit('bill:1', 1000)] },
      [],
      'unsupported',
    ],
    [
      'more credit than is owed',
      { allocations: [invoice('invoice:1', 100), credit('invoice:2', 200)] },
      [],
      'unsupported',
    ],
    ['an unknown account', {}, [CONTACT, NONE, NONE, NONE, NONE], 'rejected'],
    ['no answer for the bank', {}, [CONTACT, DOWN], 'unavailable'],
    [
      'no answer for the account',
      {},
      [CONTACT, NONE, NONE, NONE, DOWN],
      'unavailable',
    ],
    ['an unknown contact', {}, [NONE], 'rejected'],
  ])('fails with %s', async (_name, changes, answers, code) => {
    const { found } = await receive(changes, answers);
    expect(codeOf(found)).toBe(code);
  });

  it.each([
    ['money left over', { amount: 7000 }, [], 'unsupported'],
    [
      'a bill below zero as its credit',
      {
        amount: 5000,
        allocations: [
          { documentType: 'bill', documentId: 'bill:301', amount: 6000 },
          { documentType: 'vendor_credit', documentId: 'bill:9', amount: 1000 },
        ],
      },
      [],
      'unsupported',
    ],
    [
      'an account that is not of a bank',
      {},
      [CONTACT, NONE, NONE, NONE],
      'rejected',
    ],
  ])('to a vendor fails with %s', async (_name, changes, answers, code) => {
    const { found } = await pay(changes, answers);
    expect(codeOf(found)).toBe(code);
  });

  it('needs an account', async () => {
    const { http } = mockHttp([CONTACT]);
    const input = PaymentCreate.parse({
      contactId: 'customer:1',
      date: '2026-01-02',
      currency: 'USD',
      amount: 6000,
      allocations: [invoice('invoice:292', 6000)],
    });
    const found = await payments.create(callContext(http), input, {});
    expect(codeOf(found)).toBe('rejected');
  });

  it('has no amount in a currency that has none', async () => {
    const { sent } = await receive({ currency: 'XXX' }, [CONTACT, BANK, DOWN]);
    expect(bodies(sent)[2]?.[1]).toMatchObject({
      paymentDetails: [{ txnCurrency: { paymentAmount: '' } }],
    });
  });
});

it.each([
  ['a payment that is void', 'reversed', '', 1],
  ['a payment in the books', 'complete', 'unavailable', 2],
])('the void of %s', async (_name, state, code, calls) => {
  const paid = {
    key: '310',
    'customer.key': '1',
    'paymentSummary.receiptDate': '2026-01-02',
    'txnCurrency.currency': 'USD',
    'txnCurrency.totalAmount': '60.00',
    state,
  };
  const { http, sent } = mockHttp([pageOf([paid]), NONE, DOWN]);
  const id = RemoteId.parse('payment:310');
  const found = await payments.void(callContext(http), id);
  expect(codeOf(found)).toBe(code);
  expect(sent).toHaveLength(calls + 1);
});

const line = (side: string, changes: object = {}) => ({
  accountId: '9',
  side,
  amount: 100,
  tracking: [],
  ...changes,
});
const lines = (changes: object) => ({
  lines: [line('debit', changes), line('credit')],
});

const euro = (key: string, txnType: string) => ({
  key,
  'journalEntry.key': '30',
  'journalEntry.moduleName': '2.GL',
  entryDate: '2026-01-31',
  txnType,
  'glAccount.key': '9',
  txnAmount: '1.00',
  baseAmount: '1.50',
  'currency.txnCurrency': 'EUR',
  'currency.baseCurrency': 'USD',
  'currency.exchangeRate': 1.5,
});
const EURO = pageOf([euro('1', 'debit'), euro('2', 'credit')]);

describe('a write of a journal entry', () => {
  const COMPANY = reply({
    'ia::result': {
      name: 'Northwind',
      accounting: { baseCurrency: 'USD', firstFiscalMonth: 'january' },
    },
  });
  const ENTRY = [
    pageOf([{ key: '30', postingDate: '2026-01-31', state: 'posted' }]),
    COMPANY,
    NONE,
  ];
  it('makes a draft in the general journal', async () => {
    const { http, sent } = mockHttp([DOWN]);
    const input = JournalEntryCreate.parse({
      date: '2026-01-31',
      currency: 'USD',
      memo: 'Correction',
      ...lines({ contactId: 'vendor:5' }),
      post: false,
    });
    await journalEntries.create(callContext(http), input, {});
    const own = {
      txnAmount: '1.00',
      glAccount: { key: '9' },
      currency: { txnCurrency: 'USD' },
    };
    expect(bodies(sent)[0]?.[1]).toEqual({
      glJournal: { id: 'GJ' },
      state: 'draft',
      postingDate: '2026-01-31',
      description: 'Correction',
      lines: [
        { ...own, txnType: 'debit', dimensions: { vendor: { key: '5' } } },
        { ...own, txnType: 'credit' },
      ],
    });
  });

  it.each([
    ['keeps the rate of the entry', {}, 1.5],
    ['takes a new rate', { exchangeRate: '2' }, 2],
    [
      'does not use the rate for another currency',
      { currency: 'GBP' },
      undefined,
    ],
  ])('with new lines %s', async (_name, changes, exchangeRate) => {
    const { http, sent } = mockHttp([ENTRY[0] ?? DOWN, COMPANY, EURO, DOWN]);
    const input = JournalEntryUpdate.parse({ ...lines({}), ...changes });
    const id = RemoteId.parse('30');
    await journalEntries.update(callContext(http), id, input);
    const { currency = 'EUR' } = input;
    const added = {
      txnAmount: '1.00',
      glAccount: { key: '9' },
      currency: { txnCurrency: currency, exchangeRate },
    };
    const gone = { 'ia::operation': 'delete' };
    expect(bodies(sent)[3]?.[1]).toEqual({
      lines: [
        { key: '1', ...gone },
        { key: '2', ...gone },
        { ...added, txnType: 'debit' },
        { ...added, txnType: 'credit' },
      ],
    });
  });

  it.each([
    ['another state', { post: false }, ENTRY, 'unsupported'],
    ['a currency alone', { currency: 'EUR' }, ENTRY, 'unsupported'],
    ['a rate alone', { exchangeRate: '2' }, ENTRY, 'unsupported'],
    ['a wrong contact', lines({ contactId: '5' }), ENTRY, 'unsupported'],
    [
      'a wrong option',
      lines({ tracking: [{ categoryId: 'brand', optionId: 'brand:1' }] }),
      ENTRY,
      'unsupported',
    ],
    ['no entry', {}, [NONE], 'not_found'],
    ['no answer', { memo: 'x' }, [...ENTRY, DOWN], 'unavailable'],
    [
      'no amount',
      { currency: 'XXX', ...lines({}) },
      [...ENTRY, DOWN],
      'unavailable',
    ],
  ])('fails to change with %s', async (_name, changes, answers, code) => {
    const { http } = mockHttp(answers);
    const id = RemoteId.parse('30');
    const input = JournalEntryUpdate.parse(changes);
    const found = await journalEntries.update(callContext(http), id, input);
    expect(codeOf(found)).toBe(code);
  });
});
