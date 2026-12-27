import { RemoteId } from '@billfold/server';
import { describe, expect, it } from 'vitest';
import { billPayments } from '../../src/v1/paid';
import { bills, vendorCredits } from '../../src/v1/payable';
import { callContext, mockHttp, pageOf } from '../mock';

const bill = {
  key: '60',
  billNumber: 'B-6',
  'vendor.key': '43',
  createdDate: '2026-01-05',
  dueDate: '2026-02-04',
  state: 'posted',
  'currency.txnCurrency': 'USD',
  'currency.exchangeRate.rate': 1,
  totalTxnAmount: '110.00',
  totalTxnAmountDue: '110.00',
};
const billLine = {
  key: '440',
  'bill.key': '60',
  'glAccount.key': '246',
  txnAmount: '100.00',
  isSubTotal: null,
};
const billTax = {
  key: '300',
  'billLine.key': '440',
  'purchasingTaxDetail.key': '24',
  txnTaxAmount: '10.00',
};
const adjustment = {
  key: '67',
  adjustmentNumber: 'A-1',
  'vendor.key': '43',
  createdDate: '2026-01-07',
  state: 'partiallyPaid',
  'currency.txnCurrency': 'USD',
  'currency.exchangeRate': 1,
  txnTotalEntered: '-55.00',
  txnTotalDue: '-5.00',
};
const adjustmentLine = {
  key: '700',
  'apAdjustment.key': '67',
  'glAccount.key': '246',
  txnAmount: '-50.00',
};
const adjustmentTax = {
  key: '701',
  'adjustmentLine.key': '700',
  'purchasingTaxDetail.key': '24',
  txnTaxAmount: '-5.00',
};
const detail = (changes: object = {}) => ({
  key: '1059',
  'apPayment.key': '3302',
  'apPayment.state': 'confirmed',
  paymentDate: '2026-01-21',
  'bill.key': '60',
  'txnCurrency.paymentAmount': '10.00',
  ...changes,
});
const payment = (changes: object = {}) => ({
  key: '3302',
  'vendor.key': '43',
  'paymentSummary.postingDate': '2026-01-21',
  state: 'confirmed',
  'txnCurrency.currency': 'USD',
  'txnCurrency.totalAmount': '10.00',
  'financialEntity.entityId': 'BOA',
  documentNumber: '123',
  ...changes,
});
const BANK = pageOf([{ id: 'BOA', 'accounting.glAccount.key': '256' }]);

describe('a bill', () => {
  it('is owed to a vendor and has the tax rates of purchases', async () => {
    const { http } = mockHttp([
      pageOf([bill]),
      pageOf([billLine]),
      pageOf([billTax]),
    ]);
    const found = await bills.get(callContext(http), RemoteId.parse('bill:60'));
    expect(found.ok && found.value).toMatchObject({
      id: 'bill:60',
      number: 'B-6',
      contactId: 'vendor:43',
      issueDate: '2026-01-05',
      dueDate: '2026-02-04',
      lines: [
        {
          accountId: '246',
          amount: 10_000,
          taxRateId: 'purchases:24',
          taxAmount: 1000,
        },
      ],
      total: 11_000,
    });
  });
});

describe('a vendor credit', () => {
  it('is an adjustment below zero, with the bills it was used for', async () => {
    const { http } = mockHttp([
      pageOf([adjustment]),
      pageOf([adjustmentLine]),
      pageOf([adjustmentTax]),
      pageOf([
        detail({
          'apDebitAdjustment.key': '67',
          'txnCurrency.adjustmentAmount': '50.00',
        }),
      ]),
    ]);
    const found = await vendorCredits.get(
      callContext(http),
      RemoteId.parse('adjustment:67'),
    );
    expect(found.ok && found.value).toMatchObject({
      contactId: 'vendor:43',
      subtotal: 5000,
      taxTotal: 500,
      total: 5500,
      balance: 500,
      allocations: [{ documentId: 'bill:60', amount: 5000 }],
    });
  });
});

const read = async (id: string, first: object, uses: readonly object[]) => {
  const { http } = mockHttp([pageOf([first]), pageOf(uses), BANK]);
  return await billPayments.get(callContext(http), RemoteId.parse(id));
};

describe('a bill payment', () => {
  it('has the bills that it paid', async () => {
    const found = await read('payment:3302', payment(), [detail()]);
    expect(found.ok && found.value).toMatchObject({
      contactId: 'vendor:43',
      date: '2026-01-21',
      status: 'posted',
      amount: 1000,
      accountId: '256',
      allocations: [
        { documentType: 'bill', documentId: 'bill:60', amount: 1000 },
      ],
      unallocated: 0,
    });
  });

  it('that was voided pays nothing', async () => {
    const found = await read('payment:3302', payment({ state: 'voided' }), [
      detail({ 'apPayment.state': 'voided' }),
    ]);
    expect(found.ok && found.value).toMatchObject({
      status: 'void',
      allocations: [],
    });
  });

  it('can be an advance to a vendor', async () => {
    const advance = {
      key: '23',
      'vendor.key': '43',
      advanceDate: '2026-01-03',
      state: 'partiallyApplied',
      'currency.txnCurrency': 'USD',
      txnTotalEntered: '20.00',
      txnTotalDue: '12.00',
      'financialEntity.entityId': 'BOA',
    };
    const found = await read('advance:23', advance, [
      detail({
        'apPostedAdvance.key': '23',
        'txnCurrency.postedAdvanceAmount': '8.00',
      }),
    ]);
    expect(found.ok && found.value).toMatchObject({
      date: '2026-01-03',
      amount: 2000,
      allocations: [{ documentId: 'bill:60', amount: 800 }],
      unallocated: 1200,
    });
  });
});
