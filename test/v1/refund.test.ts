import { RefundCreate, RemoteId } from '@billfold/server';
import type { Result } from '@billfold/server';
import type { HttpResponse } from '@billfold/server/connector';
import { describe, expect, it } from 'vitest';
import { refunds } from '../../src/v1/refund';
import { callContext, mockHttp, pageOf, reply } from '../mock';

const DOWN = reply({}, 503);
const NONE = pageOf([]);
const CUSTOMER = pageOf([{ key: '1', id: 'C-1' }]);
const PAY_TO = pageOf([{ 'contacts.default.key': '21' }]);
const BANK = pageOf([{ id: 'BOA', 'accounting.glAccount.key': '9' }]);
const MADE = reply({ 'ia::result': { key: '346' } });
const id = RemoteId.parse('346');

const record = (fields: object = {}) =>
  pageOf([
    {
      key: '346',
      'customer.key': '1',
      refundDate: '2026-01-02',
      state: 'posted',
      'txnCurrency.currency': 'USD',
      'txnCurrency.refundAmount': '60.00',
      'financialEntity.id': 'BOA',
      ...fields,
    },
  ]);
const detail = (field: string, key: string, amount: string) => ({
  key: '773',
  'customerRefund.key': '346',
  [`${field}.key`]: key,
  txnRefundAmount: amount,
});

const codeOf = <T>(found: Result<T>): string =>
  found.ok ? '' : found.error.code;
const pathOf = <T>(found: Result<T>): string | undefined =>
  found.ok ? undefined : found.error.issues?.[0]?.path;
const read = async (answers: readonly HttpResponse[]) =>
  await refunds.get(callContext(mockHttp(answers).http), id);

describe('a refund', () => {
  it('adds up the lines of a credit, and leaves an overpayment open', async () => {
    const found = await read([
      record(),
      pageOf([
        detail('negativeInvoice', '45', '20.00'),
        detail('negativeInvoice', '45', '15.00'),
        detail('overPayment', '56', '25.00'),
      ]),
      BANK,
    ]);
    expect(found.ok && found.value).toMatchObject({
      contactId: 'customer:1',
      accountId: '9',
      allocations: [
        { documentType: 'credit_note', documentId: 'invoice:45', amount: 3500 },
      ],
      unallocated: 2500,
    });
  });

  it('without a bank account has no account', async () => {
    const found = await read([record({ 'financialEntity.id': null }), NONE]);
    expect(found.ok && found.value.accountId).toBeUndefined();
  });

  it.each([
    [
      'of the company',
      [record({ 'txnCurrency.currency': null }), DOWN],
      'unavailable',
    ],
    ['of its details', [record(), DOWN], 'unavailable'],
    ['of the bank accounts', [record(), NONE, DOWN], 'unavailable'],
    [
      'of its currency',
      [record({ 'txnCurrency.currency': 'X' }), NONE, BANK],
      'response_invalid',
    ],
    ['of itself', [NONE], 'not_found'],
  ])('is not read without what is known %s', async (_name, answers, code) => {
    expect(codeOf(await read(answers))).toBe(code);
  });
});

const PART = {
  documentType: 'credit_note',
  documentId: 'adjustment:68',
  amount: 6000,
};
const make = async (changes: object, answers: readonly HttpResponse[]) => {
  const { http, sent } = mockHttp(answers);
  const input = RefundCreate.parse({
    contactId: 'customer:1',
    date: '2026-01-02',
    currency: 'USD',
    amount: 6000,
    accountId: '9',
    allocations: [PART],
    ...changes,
  });
  return { found: await refunds.create(callContext(http), input, {}), sent };
};
const paying = (changes: object) => ({
  allocations: [{ ...PART, ...changes }],
});

describe('a new refund', () => {
  it('goes to the contact of the customer who has none for bills', async () => {
    const { sent } = await make({}, [CUSTOMER, PAY_TO, BANK, MADE, DOWN]);
    expect(sent[3]?.body).toMatchObject({ value: { payTo: { key: '21' } } });
  });

  it.each([
    [
      'a payment that was more than owed',
      paying({ documentType: 'payment', documentId: 'payment:9' }),
    ],
    ['an advance as a credit', paying({ documentId: 'advance:9' })],
    ['less than its amount', paying({ amount: 100 })],
  ])('for %s is refused', async (_name, changes) => {
    const { found, sent } = await make(changes, []);
    expect([codeOf(found), pathOf(found)]).toEqual([
      'unsupported',
      'allocations',
    ]);
    expect(sent).toEqual([]);
  });

  it.each([
    ['customer', [NONE], 'rejected', 'contactId'],
    ['contact', [CUSTOMER, DOWN], 'unavailable', undefined],
    [
      'bank account',
      [CUSTOMER, PAY_TO, NONE, NONE, NONE],
      'rejected',
      'accountId',
    ],
  ])('is not made without its %s', async (_name, answers, code, path) => {
    const { found } = await make({}, answers);
    expect([codeOf(found), pathOf(found)]).toEqual([code, path]);
  });
});
