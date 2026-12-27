// The objects that hold what customers owe: invoices, and adjustments that raise or lower it. An
// adjustment has no due date. The pages this was written from are in map/document.ts.

import { CreditNote, Invoice } from '@billfold/server';
import { DIMENSIONS, META, documentsOf } from './document';
import type { Kind } from './document';
import { Header, Line, TaxEntry } from './map/document';
import { namedSource } from './named';
import { receivableUses } from './use';

const INVOICE: Kind = {
  header: namedSource(
    { object: 'accounts-receivable/invoice', type: 'invoice' },
    {
      ...META,
      number: 'invoiceNumber',
      contact: 'customer.key',
      date: 'invoiceDate',
      dueDate: 'dueDate',
      state: 'state',
      currency: 'currency.txnCurrency',
      rate: 'currency.exchangeRate.rate',
      reference: 'referenceNumber',
      memo: 'description',
      total: 'totalTxnAmount',
      due: 'totalTxnAmountDue',
    },
    Header,
  ),
  line: namedSource(
    { object: 'accounts-receivable/invoice-line', type: 'invoice_line' },
    {
      ...DIMENSIONS,
      key: 'key',
      document: 'invoice.key',
      account: 'glAccount.key',
      amount: 'txnAmount',
      memo: 'memo',
      kind: 'isSubtotal',
    },
    Line,
  ),
  lineOf: 'invoice.key',
  tax: namedSource(
    { object: 'accounts-receivable/invoice-tax-entry', type: 'invoice_tax' },
    {
      key: 'key',
      line: 'invoiceLine.key',
      detail: 'orderEntryTaxDetail.key',
      amount: 'txnTaxAmount',
    },
    TaxEntry,
  ),
  taxOf: 'invoiceLine.key',
  total: 'totalTxnAmount',
  uses: receivableUses(
    'negativeInvoice.key',
    'txnCurrency.negativeInvoiceAmount',
  ),
  role: { contact: 'customer', tax: 'sales', name: 'invoice' },
};

const CUSTOMER_ADJUSTMENT: Kind = {
  header: namedSource(
    { object: 'accounts-receivable/adjustment', type: 'adjustment' },
    {
      ...META,
      number: 'adjustmentNumber',
      contact: 'customer.key',
      date: 'createdDate',
      dueDate: undefined,
      state: 'state',
      currency: 'txnCurrency.currency',
      rate: 'exchangeRate.rate',
      reference: 'documentNumber',
      memo: 'description',
      total: 'txnCurrency.totalEntered',
      due: 'txnCurrency.totalDue',
    },
    Header,
  ),
  line: namedSource(
    { object: 'accounts-receivable/adjustment-line', type: 'adjustment_line' },
    {
      ...DIMENSIONS,
      key: 'key',
      document: 'arAdjustment.key',
      account: 'glAccount.key',
      amount: 'txnCurrency.amount',
      memo: 'memo',
      kind: undefined,
    },
    Line,
  ),
  lineOf: 'arAdjustment.key',
  tax: namedSource(
    {
      object: 'accounts-receivable/adjustment-tax-entry',
      type: 'adjustment_tax',
    },
    {
      key: 'key',
      line: 'adjustmentLine.key',
      detail: 'orderEntryTaxDetail.key',
      amount: 'txnTaxAmount',
    },
    TaxEntry,
  ),
  taxOf: 'adjustmentLine.key',
  total: 'txnCurrency.totalEntered',
  uses: receivableUses('arAdjustment.key', 'txnCurrency.adjustmentAmount'),
  role: { contact: 'customer', tax: 'sales', name: 'adjustment' },
};

export const invoices = documentsOf(
  [INVOICE, CUSTOMER_ADJUSTMENT],
  false,
  Invoice,
);
export const creditNotes = documentsOf(
  [CUSTOMER_ADJUSTMENT, INVOICE],
  true,
  CreditNote,
);
