// The objects that hold money from customers: payments and advances. The pages this was written from
// are in map/payment.ts. The date of a payment is the posting date of its summary, since `paidDate` is
// the day on which the invoice was fully paid.

import { Payment } from '@billfold/server';
import type { HandlerOf } from '@billfold/server/connector';
import { META } from './document';
import { given } from './map/body';
import { refTo } from './map/document-body';
import { Paid } from './map/payment';
import { namedSource } from './named';
import { paymentsOf } from './payment';
import type { PaidKind } from './payment';
import type { PaidShape } from './payment-writes';
import { receivableUses } from './use';

const PAYMENT: PaidKind = {
  source: namedSource(
    { object: 'accounts-receivable/payment', type: 'payment' },
    {
      ...META,
      contact: 'customer.key',
      date: 'paymentSummary.receiptDate',
      state: 'state',
      currency: 'txnCurrency.currency',
      rate: 'exchangeRate.rate',
      amount: 'txnCurrency.totalAmount',
      left: undefined,
      account: 'undepositedGLAccount.key',
      bank: 'financialEntity.id',
      reference: 'documentNumber',
      memo: 'description',
    },
    Paid,
  ),
  states: ['complete', 'reconciled', 'reversed', 'reversal'],
  uses: receivableUses('arPayment.key', 'txnCurrency.paymentAmount'),
  role: { name: 'payment', contact: 'customer', document: 'invoice' },
  reversal: 'reversedDate',
};

const ADVANCE: PaidKind = {
  source: namedSource(
    { object: 'accounts-receivable/advance', type: 'advance' },
    {
      ...META,
      contact: 'customer.key',
      date: 'paymentInformation.receiptDate',
      state: 'state',
      currency: 'paymentInformation.currency.txnCurrency',
      rate: 'paymentInformation.currency.exchangeRate',
      amount: 'txnTotalEntered',
      left: 'paymentInformation.totalTxnAmountDue',
      account: 'glAccount.key',
      bank: 'paymentInformation.financialEntity.id',
      reference: 'referenceNumber',
      memo: 'description',
    },
    Paid,
  ),
  states: [
    'posted',
    'selected',
    'partiallyApplied',
    'fullyApplied',
    'reconciled',
    'reversed',
    'reversal',
  ],
  uses: receivableUses('postedAdvance.key', 'txnCurrency.postedAdvanceAmount'),
  role: { name: 'advance', contact: 'customer', document: 'invoice' },
  reversal: 'reversedDate',
};

const NEW: PaidShape = {
  head: head =>
    given({
      customer: { id: head.contact },
      financialEntity: refTo('id', head.bank),
      undepositedGLAccount: refTo('id', head.account),
      paymentMethod: 'eft',
      documentNumber: head.reference,
      description: head.memo,
      paymentSummary: { receiptDate: head.date },
      txnCurrency: { currency: head.currency },
      overPaymentAmount: head.over,
      paymentDetails: head.details,
      state: 'complete',
    }),
  details: {
    documents: { invoice: 'arInvoice', adjustment: 'positiveAdjustment' },
    credits: {
      invoice: { field: 'negativeInvoice', amount: 'negativeInvoiceAmount' },
      adjustment: { field: 'arAdjustment', amount: 'adjustmentAmount' },
    },
  },
  isLoose: true,
};

export const payments = paymentsOf(
  [PAYMENT, ADVANCE],
  NEW,
  Payment,
) satisfies HandlerOf<'payment'>;
