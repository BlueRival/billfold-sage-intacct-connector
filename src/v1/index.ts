// The adapter for version 1 of Sage Intacct's REST API.
// Limits, from https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api/api-essentials/txn-volume-concurrency-scaling
// (read 2026-12-27): the lowest tier lets one application have 6 calls open at a time in a company. The
// connector uses 4, so other work of the same application gets through.

import { AdapterId } from '@billfold/server/connector';
import type { Adapter } from '@billfold/server/connector';
import { accounts } from './account';
import {
  ACCOUNT,
  CONTACT,
  CREDIT,
  ITEM,
  JOURNAL_ENTRY,
  LEDGER_LINE,
  OWED,
  PAID,
  PAID_OUT,
  REFUND,
  TAX_RATE,
  TRACKING_CATEGORY,
  TRACKING_OPTION,
} from './capabilities';
import { classify } from './classify';
import { company } from './company';
import { contacts } from './contact';
import { items } from './item';
import { journalEntries } from './journal';
import { ledger } from './ledger';
import { billPayments } from './paid';
import { bills, vendorCredits } from './payable';
import { creditNotes, invoices } from './receivable';
import { payments } from './received';
import { refunds } from './refund';
import { taxRates } from './tax';
import { trackingCategories, trackingOptions } from './tracking';

// Core computes the reports. The API makes its own only as files.
const ACCRUAL = { basis: ['accrual'] } as const;

const CAPABILITIES: Adapter['capabilities'] = {
  // A customer and a vendor are two records.
  contactRoles: 'separate',
  currencies: 'any',
  objects: {
    account: ACCOUNT,
    contact: CONTACT,
    item: ITEM,
    tax_rate: TAX_RATE,
    tracking_category: TRACKING_CATEGORY,
    tracking_option: TRACKING_OPTION,
    invoice: OWED,
    credit_note: CREDIT,
    payment: PAID,
    bill: OWED,
    vendor_credit: CREDIT,
    bill_payment: PAID_OUT,
    refund: REFUND,
    journal_entry: JOURNAL_ENTRY,
    ledger_line: LEDGER_LINE,
  },
  absent: ['vendor_refund'],
  reports: {
    trial_balance: ACCRUAL,
    profit_and_loss: ACCRUAL,
    balance_sheet: ACCRUAL,
    general_ledger: ACCRUAL,
    // Every use of a payment and a credit has its day, so past days work too.
    aged_receivables: { ...ACCRUAL, anyDay: true },
    aged_payables: { ...ACCRUAL, anyDay: true },
  },
};

const LIMITS: Adapter['limits'] = [
  { kind: 'concurrency', scope: 'tenant', limit: 4 },
];

export const adapterOf = (): Adapter => ({
  id: AdapterId.parse('v1'),
  capabilities: CAPABILITIES,
  limits: LIMITS,
  classify,
  company,
  objects: {
    account: accounts,
    contact: contacts,
    item: items,
    tax_rate: taxRates,
    tracking_category: trackingCategories,
    tracking_option: trackingOptions,
    invoice: invoices,
    credit_note: creditNotes,
    payment: payments,
    bill: bills,
    vendor_credit: vendorCredits,
    bill_payment: billPayments,
    refund: refunds,
    journal_entry: journalEntries,
  },
  ledger,
});
