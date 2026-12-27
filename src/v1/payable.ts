// The objects that hold what the company owes to vendors: bills, and adjustments that raise or lower
// it. The pages this was written from are in map/document.ts. The date of a bill is its
// `createdDate`, which the user gives. The day on which the record was made is in `audit`.

import { Bill, VendorCredit } from '@billfold/server';
import type { HandlerOf } from '@billfold/server/connector';
import { DIMENSIONS } from './dimensions';
import { META, documentsOf } from './document';
import type { Kind } from './document';
import { given, group } from './map/body';
import type { Body } from './map/body';
import { rateTo, refTo } from './map/document-body';
import type { Head } from './map/document-body';
import { Header, Line, TaxEntry } from './map/document';
import { namedSource } from './named';
import { payableUses } from './use';

const billHead = (head: Head): Body =>
  given({
    billNumber: head.number,
    vendor: refTo('id', head.contact),
    createdDate: head.date,
    dueDate: head.dueDate,
    currency: group({
      txnCurrency: head.currency,
      exchangeRate: group({ rate: rateTo(head.rate) }),
    }),
    referenceNumber: head.reference,
    description: head.memo,
  });

const adjustmentHead = (head: Head): Body =>
  given({
    adjustmentNumber: head.number,
    vendor: refTo('id', head.contact),
    createdDate: head.date,
    currency: group({
      txnCurrency: head.currency,
      exchangeRate: rateTo(head.rate),
    }),
    referenceNumber: head.reference,
    description: head.memo,
  });

const PAYABLE = {
  amount: (txnAmount: string): Body => ({ txnAmount }),
  detail: 'purchasingTaxDetail',
} as const;

const BILL: Kind = {
  header: namedSource(
    { object: 'accounts-payable/bill', type: 'bill' },
    {
      ...META,
      number: 'billNumber',
      contact: 'vendor.key',
      date: 'createdDate',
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
  total: 'totalTxnAmount',
  line: namedSource(
    { object: 'accounts-payable/bill-line', type: 'bill_line' },
    {
      ...DIMENSIONS,
      key: 'key',
      document: 'bill.key',
      account: 'glAccount.key',
      amount: 'txnAmount',
      memo: 'memo',
      kind: 'isSubTotal',
    },
    Line,
  ),
  lineOf: 'bill.key',
  tax: namedSource(
    { object: 'accounts-payable/bill-tax-entry', type: 'bill_tax' },
    {
      key: 'key',
      line: 'billLine.key',
      detail: 'purchasingTaxDetail.key',
      amount: 'txnTaxAmount',
    },
    TaxEntry,
  ),
  taxOf: 'billLine.key',
  uses: payableUses('inlineBill.key', 'txnCurrency.inlineAmount'),
  role: { contact: 'vendor', tax: 'purchases', name: 'bill' },
  shape: { head: billHead, ...PAYABLE },
  reversal: 'reverseDate',
};

const VENDOR_ADJUSTMENT: Kind = {
  header: namedSource(
    { object: 'accounts-payable/adjustment', type: 'bill_adjustment' },
    {
      ...META,
      number: 'adjustmentNumber',
      contact: 'vendor.key',
      date: 'createdDate',
      dueDate: undefined,
      state: 'state',
      currency: 'currency.txnCurrency',
      rate: 'currency.exchangeRate',
      reference: 'referenceNumber',
      memo: 'description',
      total: 'txnTotalEntered',
      due: 'txnTotalDue',
    },
    Header,
  ),
  total: 'txnTotalEntered',
  line: namedSource(
    {
      object: 'accounts-payable/adjustment-line',
      type: 'bill_adjustment_line',
    },
    {
      ...DIMENSIONS,
      key: 'key',
      document: 'apAdjustment.key',
      account: 'glAccount.key',
      amount: 'txnAmount',
      memo: 'memo',
      kind: undefined,
    },
    Line,
  ),
  lineOf: 'apAdjustment.key',
  tax: namedSource(
    {
      object: 'accounts-payable/adjustment-tax-entry',
      type: 'bill_adjustment_tax',
    },
    {
      key: 'key',
      line: 'adjustmentLine.key',
      detail: 'purchasingTaxDetail.key',
      amount: 'txnTaxAmount',
    },
    TaxEntry,
  ),
  taxOf: 'adjustmentLine.key',
  uses: payableUses('apDebitAdjustment.key', 'txnCurrency.adjustmentAmount'),
  role: { contact: 'vendor', tax: 'purchases', name: 'adjustment' },
  shape: { head: adjustmentHead, ...PAYABLE },
  reversal: 'reverseDate',
};

export const bills = documentsOf(
  [BILL, VENDOR_ADJUSTMENT],
  false,
  Bill,
) satisfies HandlerOf<'bill'>;
export const vendorCredits = documentsOf(
  [VENDOR_ADJUSTMENT, BILL],
  true,
  VendorCredit,
) satisfies HandlerOf<'vendor_credit'>;
