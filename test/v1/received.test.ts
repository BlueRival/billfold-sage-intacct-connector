import { RemoteId } from '@billfold/server';
import type { Payment, Result } from '@billfold/server';
import type { HttpRequest, HttpResponse } from '@billfold/server/connector';
import { describe, expect, it } from 'vitest';
import { payments } from '../../src/v1/received';
import { callContext, mockHttp, pageOf, reply } from '../mock';

const payment = (changes: object = {}) => ({
  key: '464',
  'audit.createdDateTime': '2026-01-10T09:30:00Z',
  'audit.modifiedDateTime': '2026-01-11T10:00:00Z',
  'customer.key': '8',
  'paymentSummary.receiptDate': '2026-01-10',
  state: 'complete',
  'txnCurrency.currency': 'USD',
  'exchangeRate.rate': 1,
  'txnCurrency.totalAmount': '250.00',
  'financialEntity.id': 'BOA',
  documentNumber: '1567',
  description: 'January',
  ...changes,
});
const advance = (changes: object = {}) => ({
  key: '1169',
  'customer.key': '8',
  'paymentInformation.receiptDate': '2026-01-09',
  state: 'partiallyApplied',
  'paymentInformation.currency.txnCurrency': 'USD',
  txnTotalEntered: '10.00',
  'paymentInformation.totalTxnAmountDue': '4.00',
  'glAccount.key': '356',
  ...changes,
});
const detail = (changes: object = {}) => ({
  key: '127',
  'arPayment.key': '464',
  'arPayment.state': 'complete',
  paymentDate: '2026-01-10',
  'arInvoice.key': '406',
  'txnCurrency.paymentAmount': '100.00',
  ...changes,
});
const bank = (field = 'accounting.glAccount.key') =>
  pageOf([{ id: 'BOA', [field]: '256' }]);
const NONE = pageOf([]);
const DOWN = reply({}, 503);

const read = async (
  answers: readonly HttpResponse[],
  id = 'payment:464',
): Promise<{
  readonly found: Result<Payment>;
  readonly sent: readonly HttpRequest[];
}> => {
  const { http, sent } = mockHttp(answers);
  const found = await payments.get(callContext(http), RemoteId.parse(id));
  return { found, sent };
};

describe('a payment', () => {
  it('has the documents that it paid, and what is left', async () => {
    const { found } = await read([
      pageOf([payment()]),
      pageOf([
        detail(),
        // Another line of the same invoice.
        detail({ key: '128', 'txnCurrency.paymentAmount': '50.00' }),
        detail({ key: '129', 'arInvoice.key': '407' }),
        // A credit that was used in the payment.
        detail({ key: '130', 'txnCurrency.paymentAmount': null }),
      ]),
      bank(),
    ]);
    expect(found.ok && found.value).toEqual({
      id: 'payment:464',
      createdAt: '2026-01-10T09:30:00Z',
      updatedAt: '2026-01-11T10:00:00Z',
      contactId: 'customer:8',
      date: '2026-01-10',
      status: 'posted',
      currency: 'USD',
      exchangeRate: '1',
      amount: 25_000,
      accountId: '256',
      reference: '1567',
      memo: 'January',
      allocations: [
        {
          documentType: 'invoice',
          documentId: 'invoice:406',
          amount: 15_000,
          date: '2026-01-10',
        },
        {
          documentType: 'invoice',
          documentId: 'invoice:407',
          amount: 10_000,
          date: '2026-01-10',
        },
      ],
      unallocated: 0,
    });
  });

  it('that was reversed is void and pays nothing', async () => {
    const { found } = await read([
      pageOf([payment({ state: 'reversed' })]),
      pageOf([detail({ 'arPayment.state': 'reversed' })]),
      bank(),
    ]);
    expect(found.ok && found.value).toMatchObject({
      status: 'void',
      allocations: [],
    });
  });

  it('that is not in a bank yet has the account of undeposited funds', async () => {
    const { found, sent } = await read([
      pageOf([payment({ 'undepositedGLAccount.key': '99' })]),
      NONE,
    ]);
    expect(found.ok && found.value.accountId).toBe('99');
    expect(sent).toHaveLength(2);
  });

  it('looks for its bank account among the cards last', async () => {
    const { found, sent } = await read([
      pageOf([payment()]),
      NONE,
      NONE,
      NONE,
      bank('accounting.offsetGLAccount.key'),
    ]);
    expect(found.ok && found.value.accountId).toBe('256');
    expect(sent[4]?.body).toMatchObject({
      value: {
        object: 'cash-management/credit-card-account',
        filters: [{ $in: { id: ['BOA'] } }],
      },
    });
  });

  it('is asked for only when it is in the books', async () => {
    const { found, sent } = await read([NONE]);
    expect(found.ok ? '' : found.error.code).toBe('not_found');
    expect(sent[0]?.body).toMatchObject({
      value: {
        filters: [
          { $eq: { key: '464' } },
          {
            $in: { state: ['complete', 'reconciled', 'reversed', 'reversal'] },
          },
        ],
      },
    });
  });

  it('with a currency that is not one is refused', async () => {
    const { found } = await read([
      pageOf([payment({ 'txnCurrency.currency': 'dollars' })]),
      NONE,
      bank(),
    ]);
    expect(found.ok ? '' : found.error.code).toBe('response_invalid');
  });

  it.each([
    [
      'the company',
      [pageOf([payment({ 'txnCurrency.currency': null })]), DOWN],
    ],
    ['what it paid', [pageOf([payment()]), DOWN]],
    ['its bank account', [pageOf([payment()]), NONE, DOWN]],
  ])('fails when %s cannot be read', async (_name, answers) => {
    const { found } = await read(answers);
    expect(found.ok ? '' : found.error.code).toBe('unavailable');
  });
});

describe('an advance', () => {
  it('is a payment, with what is still due as the rest', async () => {
    const { found, sent } = await read(
      [
        pageOf([advance()]),
        pageOf([
          detail({
            'postedAdvance.key': '1169',
            'txnCurrency.postedAdvanceAmount': '6.00',
          }),
        ]),
      ],
      'advance:1169',
    );
    expect(found.ok && found.value).toMatchObject({
      id: 'advance:1169',
      date: '2026-01-09',
      amount: 1000,
      accountId: '356',
      allocations: [{ documentId: 'invoice:406', amount: 600 }],
      unallocated: 400,
    });
    expect(sent[1]?.body).toMatchObject({
      value: { filters: [{ $in: { 'postedAdvance.key': ['1169'] } }] },
    });
  });
});
