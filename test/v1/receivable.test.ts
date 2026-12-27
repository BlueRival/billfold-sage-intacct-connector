import { RemoteId } from '@billfold/server';
import type { CreditNote, Invoice, Result } from '@billfold/server';
import type { HttpResponse } from '@billfold/server/connector';
import { describe, expect, it } from 'vitest';
import { creditNotes, invoices } from '../../src/v1/receivable';
import { callContext, mockHttp, pageOf, reply } from '../mock';

const invoice = (changes: object = {}) => ({
  key: '292',
  'audit.createdDateTime': '2026-01-02T09:30:00Z',
  'audit.modifiedDateTime': '2026-01-03T10:00:00Z',
  invoiceNumber: 'INV-7',
  'customer.key': '1',
  invoiceDate: '2026-01-02',
  dueDate: '2026-02-01',
  state: 'partiallyPaid',
  'currency.txnCurrency': 'AUD',
  'currency.exchangeRate.rate': 1.5,
  referenceNumber: 'PO-9',
  description: 'January',
  totalTxnAmount: '440.00',
  totalTxnAmountDue: '140.00',
  ...changes,
});
const line = (changes: object = {}) => ({
  key: '2702',
  'invoice.key': '292',
  'glAccount.key': '254',
  txnAmount: '400.00',
  memo: 'Bread',
  isSubtotal: null,
  'dimensions.item.key': '5',
  'dimensions.department.key': '11',
  'dimensions.location.key': null,
  ...changes,
});
const tax = (changes: object = {}) => ({
  key: '2704',
  'invoiceLine.key': '2702',
  'orderEntryTaxDetail.key': '20',
  txnTaxAmount: '40.00',
  ...changes,
});
const adjustment = (changes: object = {}) => ({
  key: '288',
  adjustmentNumber: 'ADJ-1',
  'customer.key': '1',
  createdDate: '2026-01-09',
  state: 'posted',
  'txnCurrency.currency': 'AUD',
  'exchangeRate.rate': '1',
  'txnCurrency.totalEntered': '-150.00',
  'txnCurrency.totalDue': '-100.00',
  ...changes,
});
const adjustmentLine = {
  key: '2686',
  'arAdjustment.key': '288',
  'glAccount.key': '254',
  'txnCurrency.amount': '-125',
};
const adjustmentTax = {
  key: '2688',
  'adjustmentLine.key': '2686',
  'orderEntryTaxDetail.key': '89',
  txnTaxAmount: '-25.00',
};
const detail = (changes: object = {}) => ({
  key: '94',
  'arPayment.state': 'complete',
  paymentDate: '2026-01-10',
  'arInvoice.key': '292',
  'arAdjustment.key': '288',
  'txnCurrency.adjustmentAmount': '50.00',
  ...changes,
});

const read = async (
  answers: readonly HttpResponse[],
  id = 'invoice:292',
): Promise<Result<Invoice>> =>
  await invoices.get(callContext(mockHttp(answers).http), RemoteId.parse(id));
const readCredit = async (
  answers: readonly HttpResponse[],
  id = 'adjustment:288',
): Promise<Result<CreditNote>> =>
  await creditNotes.get(
    callContext(mockHttp(answers).http),
    RemoteId.parse(id),
  );
const DOWN = reply({}, 503);

describe('an invoice', () => {
  it('has its lines with their tax and tracking', async () => {
    const found = await read([
      pageOf([invoice()]),
      pageOf([line()]),
      pageOf([tax()]),
    ]);
    expect(found.ok && found.value).toEqual({
      id: 'invoice:292',
      createdAt: '2026-01-02T09:30:00Z',
      updatedAt: '2026-01-03T10:00:00Z',
      number: 'INV-7',
      contactId: 'customer:1',
      issueDate: '2026-01-02',
      dueDate: '2026-02-01',
      status: 'open',
      currency: 'AUD',
      exchangeRate: '1.5',
      taxMode: 'exclusive',
      reference: 'PO-9',
      memo: 'January',
      lines: [
        {
          id: '2702',
          description: 'Bread',
          itemId: '5',
          accountId: '254',
          amount: 40_000,
          taxRateId: 'sales:20',
          taxAmount: 4000,
          tracking: [{ categoryId: 'department', optionId: 'department:11' }],
        },
      ],
      subtotal: 40_000,
      taxTotal: 4000,
      total: 44_000,
      balance: 14_000,
    });
  });

  it('counts a line that the system made for tax as tax', async () => {
    const found = await read([
      pageOf([invoice()]),
      pageOf([
        line(),
        line({ key: '2703', txnAmount: '40.00', isSubtotal: 'tax' }),
      ]),
      pageOf([]),
    ]);
    expect(found.ok && found.value).toMatchObject({
      lines: [{ id: '2702' }],
      taxTotal: 4000,
      taxMode: 'exclusive',
    });
  });

  it('has the sum of several taxes of a line, and no rate', async () => {
    const found = await read([
      pageOf([invoice()]),
      pageOf([line()]),
      pageOf([
        tax({ txnTaxAmount: '30.00' }),
        tax({ key: '2705', txnTaxAmount: '10.00' }),
      ]),
    ]);
    const [first] = found.ok ? found.value.lines : [];
    expect(first?.taxAmount).toBe(4000);
    expect(first).not.toHaveProperty('taxRateId');
  });

  it('has the currency of the company when it names none', async () => {
    const found = await read([
      pageOf([invoice({ 'currency.txnCurrency': null })]),
      reply(
        JSON.stringify({
          'ia::result': {
            name: 'Northwind',
            accounting: { baseCurrency: 'USD', firstFiscalMonth: 'january' },
          },
        }),
      ),
      pageOf([line({ txnAmount: '440.00' })]),
      pageOf([]),
    ]);
    expect(found.ok && found.value).toMatchObject({
      currency: 'USD',
      taxMode: 'none',
    });
  });

  it.each([
    ['submitted', 'awaiting_approval'],
    ['declined', 'draft'],
    ['paid', 'closed'],
    ['reversed', 'void'],
  ])('that is %s has the status %s', async (state, status) => {
    const found = await read([pageOf([invoice({ state })]), pageOf([])]);
    expect(found.ok && found.value.status).toBe(status);
  });

  it.each([
    ['a state that is not documented', { state: 'archived' }],
    ['a currency that is not one', { 'currency.txnCurrency': 'dollars' }],
    ['an amount that is not one', { totalTxnAmount: 'much' }],
  ])('with %s is refused', async (_name, changes) => {
    const found = await read([pageOf([invoice(changes)]), pageOf([])]);
    expect(found.ok ? '' : found.error.code).toBe('response_invalid');
  });

  it.each([
    ['the lines', [pageOf([invoice()]), DOWN]],
    ['the tax entries', [pageOf([invoice()]), pageOf([line()]), DOWN]],
    [
      'the company',
      [pageOf([invoice({ 'currency.txnCurrency': null })]), DOWN],
    ],
  ])('fails when %s cannot be read', async (_name, answers) => {
    const found = await read(answers);
    expect(found.ok ? '' : found.error.code).toBe('unavailable');
  });

  it('comes from invoices and adjustments that are not below zero', async () => {
    const { http, sent } = mockHttp([
      pageOf([invoice(), invoice({ key: '293' })]),
      pageOf([line(), line({ key: '2710', 'invoice.key': '293' })]),
      pageOf([tax()]),
      pageOf([]),
    ]);
    const first = await invoices.list(callContext(http), {});
    expect(first.ok && first.value.items.map(one => one.lines.length)).toEqual([
      1, 1,
    ]);
    const cursor = first.ok ? first.value.nextCursor : undefined;
    const second = await invoices.list(
      callContext(http),
      cursor === undefined ? {} : { cursor },
    );
    expect(second.ok && second.value).toEqual({ items: [] });
    expect(sent[0]?.body).toMatchObject({
      value: {
        object: 'accounts-receivable/invoice',
        filters: [{ $gte: { totalTxnAmount: '0' } }],
      },
    });
    expect(sent[3]?.body).toMatchObject({
      value: {
        object: 'accounts-receivable/adjustment',
        filters: [{ $gte: { 'txnCurrency.totalEntered': '0' } }],
      },
    });
  });
});

describe('a credit note', () => {
  const CREDIT = [
    pageOf([adjustment()]),
    pageOf([adjustmentLine]),
    pageOf([adjustmentTax]),
  ];

  it('turns the amounts of an adjustment below zero around', async () => {
    const found = await readCredit([...CREDIT, pageOf([detail()])]);
    expect(found.ok && found.value).toMatchObject({
      id: 'adjustment:288',
      number: 'ADJ-1',
      issueDate: '2026-01-09',
      lines: [{ amount: 12_500, taxRateId: 'sales:89', taxAmount: 2500 }],
      subtotal: 12_500,
      taxTotal: 2500,
      total: 15_000,
      balance: 10_000,
      allocations: [
        { documentId: 'invoice:292', amount: 5000, date: '2026-01-10' },
      ],
    });
  });

  it.each([
    [
      'names an adjustment that it paid',
      { 'arInvoice.key': null, 'positiveAdjustment.key': '300' },
      ['adjustment:300'],
    ],
    [
      'leaves out a detail that names no document',
      { 'arInvoice.key': null },
      [],
    ],
    ['leaves out a reversed payment', { 'arPayment.state': 'reversed' }, []],
    [
      'leaves out a detail without an amount',
      { 'txnCurrency.adjustmentAmount': null },
      [],
    ],
  ])('%s', async (_name, changes, expected) => {
    const found = await readCredit([...CREDIT, pageOf([detail(changes)])]);
    expect(
      found.ok && found.value.allocations.map(one => one.documentId),
    ).toEqual(expected);
  });

  it('can be an invoice below zero', async () => {
    const { http, sent } = mockHttp([
      pageOf([invoice({ totalTxnAmount: '-10.00', totalTxnAmountDue: '0' })]),
      pageOf([line({ txnAmount: '-10.00' })]),
      pageOf([]),
      pageOf([
        detail({
          'arInvoice.key': '7',
          'arAdjustment.key': null,
          'negativeInvoice.key': '292',
          'txnCurrency.negativeInvoiceAmount': '10.00',
        }),
      ]),
    ]);
    const found = await creditNotes.get(
      callContext(http),
      RemoteId.parse('invoice:292'),
    );
    expect(found.ok && found.value).toMatchObject({
      total: 1000,
      balance: 0,
      allocations: [{ documentId: 'invoice:7', amount: 1000 }],
    });
    expect(sent[3]?.body).toMatchObject({
      value: { filters: [{ $in: { 'negativeInvoice.key': ['292'] } }] },
    });
  });

  it('fails when its uses cannot be read', async () => {
    const found = await readCredit([...CREDIT, DOWN]);
    expect(found.ok ? '' : found.error.code).toBe('unavailable');
  });
});
