// The objects that hold money to vendors: payments and advances. The pages this was written from are
// in map/payment.ts. The date of a payment is the posting date of its summary, since `paymentDate` is
// the day on which it should be made. A payment that waits for approval, or is approved and not sent, is
// not paid yet.

import { BillPayment } from '@billfold/server';
import type { HandlerOf } from '@billfold/server/connector';
import { META } from './document';
import { given, group } from './map/body';
import { Paid } from './map/payment';
import { namedSource } from './named';
import { paymentsOf } from './payment';
import type { PaidKind } from './payment';
import type { PaidShape } from './payment-writes';
import { payableUses } from './use';

const PAYMENT: PaidKind = {
  source: namedSource(
    { object: 'accounts-payable/payment', type: 'bill_payment' },
    {
      ...META,
      contact: 'vendor.key',
      date: 'paymentSummary.postingDate',
      state: 'state',
      currency: 'txnCurrency.currency',
      rate: 'exchangeRate.rate',
      amount: 'txnCurrency.totalAmount',
      left: undefined,
      account: undefined,
      bank: 'financialEntity.entityId',
      reference: 'documentNumber',
      memo: 'description',
    },
    Paid,
  ),
  states: ['confirmed', 'delivered', 'quickDelivery', 'voided', 'printVoided'],
  uses: payableUses('apPayment.key', 'txnCurrency.paymentAmount'),
  role: { name: 'payment', contact: 'vendor', document: 'bill' },
  reversal: 'paymentDate',
};

const ADVANCE: PaidKind = {
  source: namedSource(
    { object: 'accounts-payable/advance', type: 'bill_advance' },
    {
      ...META,
      contact: 'vendor.key',
      date: 'advanceDate',
      state: 'state',
      currency: 'currency.txnCurrency',
      rate: 'currency.exchangeRate.rate',
      amount: 'txnTotalEntered',
      left: 'txnTotalDue',
      account: undefined,
      bank: 'financialEntity.entityId',
      reference: 'referenceNumber',
      memo: 'description',
    },
    Paid,
  ),
  states: ['advancePaid', 'partiallyApplied', 'fullyApplied', 'void', 'voided'],
  uses: payableUses('apPostedAdvance.key', 'txnCurrency.postedAdvanceAmount'),
  role: { name: 'advance', contact: 'vendor', document: 'bill' },
  reversal: 'reversedDate',
};

const NEW: PaidShape = {
  head: head =>
    given({
      vendor: { id: head.contact },
      financialEntity: group({ entityId: head.bank }),
      paymentMethod: 'eft',
      paymentDate: head.date,
      documentNumber: head.reference,
      description: head.memo,
      txnCurrency: { currency: head.currency },
      details: head.details,
      state: 'confirmed',
    }),
  details: {
    documents: { bill: 'bill', adjustment: 'apCreditAdjustment' },
    // The manual names no field for a bill below zero, so it cannot be used as a credit.
    credits: {
      adjustment: { field: 'apDebitAdjustment', amount: 'adjustmentAmount' },
    },
  },
  isLoose: false,
};

export const billPayments = paymentsOf(
  [PAYMENT, ADVANCE],
  NEW,
  BillPayment,
) satisfies HandlerOf<'bill_payment'>;
