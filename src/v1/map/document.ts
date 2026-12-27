// Maps invoices, bills and adjustments to unified documents. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Accounts receivable and Accounts
// payable: Invoices, Bills, Adjustments, their lines, their tax entries and Payment details; read
// 2026-12-27).
//
// - An adjustment "applies a credit or debit in order to modify the amount owed", and the sign of its
//   total says which. What is owed is positive, so a document below zero is a credit note or a vendor
//   credit, with its amounts turned around, and every other one is an invoice or a bill.
// - A line is without its tax, which is in the tax entries of the line. The tax of the document is its
//   total less its lines, so the three always agree. A line that the system made for tax (`tax`) is part
//   of that tax and not a line. A line with several tax entries has their sum and no tax rate.

import { toMinorUnits } from '@billfold/server';
import type { CurrencyCode, DocumentStatus } from '@billfold/server';
import { z } from 'zod';
import { present } from './common';

const Text = z.string().optional();

/** The names of the fields of a document, whatever object it comes from. */
export const Header = z.object({
  key: z.string(),
  created: Text,
  modified: Text,
  number: Text,
  contact: z.string(),
  date: z.string(),
  dueDate: Text,
  state: z.string(),
  currency: Text,
  rate: Text,
  reference: Text,
  memo: Text,
  total: z.string(),
  due: z.string(),
});
export type Header = z.infer<typeof Header>;

export const Line = z.object({
  key: z.string(),
  document: z.string(),
  account: Text,
  amount: z.string(),
  memo: Text,
  kind: Text,
  item: Text,
  department: Text,
  location: Text,
  class: Text,
  project: Text,
});
export type Line = z.infer<typeof Line>;

export const TaxEntry = z.object({
  key: z.string(),
  line: z.string(),
  detail: Text,
  amount: z.string(),
});
export type TaxEntry = z.infer<typeof TaxEntry>;

/** A part of a credit that was used for a document. */
export interface Used {
  readonly credit: string;
  readonly documentId: string;
  readonly amount: string;
  readonly date: string | undefined;
}

/** Whether the document is owed by a customer or to a vendor, and whether it is a credit. */
export interface Role {
  /** What the id of the contact and of a tax rate starts with. */
  readonly contact: 'customer' | 'vendor';
  readonly tax: 'sales' | 'purchases';
  /** What the id of the document starts with. */
  readonly name: string;
  readonly credit: boolean;
}

/** A document with everything that was read for it. */
export interface Parts {
  readonly header: Header;
  readonly currency: CurrencyCode;
  readonly lines: readonly Line[];
  readonly taxes: readonly TaxEntry[];
  readonly used: readonly Used[];
}

const STATUS: Readonly<Record<string, DocumentStatus>> = {
  draft: 'draft',
  analyzing: 'draft',
  declined: 'draft',
  submitted: 'awaiting_approval',
  partiallyApproved: 'awaiting_approval',
  posted: 'open',
  partiallyPaid: 'open',
  selected: 'open',
  paid: 'closed',
  noValue: 'closed',
  reversed: 'void',
  reversal: 'void',
};

/** Amounts of one document. One that cannot be read is NaN, which no unified schema takes. */
export type Amount = (text: string) => number;

/** Reads amounts in minor units, turned around for a credit. */
export const amountsIn =
  (currency: CurrencyCode, credit = false): Amount =>
  text => {
    const read = toMinorUnits(text, currency);
    if (!read.ok) {
      return Number.NaN;
    }
    // Adding 0 turns minus zero into zero.
    return (credit ? -read.value : read.value) + 0;
  };

const sum = (amounts: readonly number[]): number =>
  amounts.reduce((total, amount) => total + amount, 0);

const DIMENSIONS = ['department', 'location', 'class', 'project'] as const;

/** The options of the dimensions that a line names. */
export const trackingOf = (
  line: Readonly<Pick<Line, (typeof DIMENSIONS)[number]>>,
): readonly object[] =>
  DIMENSIONS.flatMap(kind => {
    const key = line[kind];
    return key === undefined
      ? []
      : [{ categoryId: kind, optionId: `${kind}:${key}` }];
  });

function taxOf(
  taxes: readonly TaxEntry[],
  amount: Amount,
  { tax }: Role,
): object {
  if (taxes.length === 0) {
    return {};
  }
  const [first] = taxes;
  const detail = taxes.length === 1 ? first?.detail : undefined;
  return {
    taxRateId: detail === undefined ? undefined : `${tax}:${detail}`,
    taxAmount: sum(taxes.map(entry => amount(entry.amount))),
  };
}

const lineFrom = (line: Line, { taxes, amount, role }: LineContext): object =>
  present({
    id: line.key,
    description: line.memo,
    itemId: line.item,
    accountId: line.account,
    amount: amount(line.amount),
    ...taxOf(
      taxes.filter(entry => entry.line === line.key),
      amount,
      role,
    ),
    tracking: trackingOf(line),
  });
interface LineContext {
  readonly taxes: readonly TaxEntry[];
  readonly amount: Amount;
  readonly role: Role;
}

// An allocation is positive, whatever the sign of the document that it pays.
const allocationFrom = (used: Used, amount: Amount): object =>
  present({
    documentId: used.documentId,
    amount: Math.abs(amount(used.amount)),
    date: used.date,
  });

// The fields that hold amounts. The tax is what the total has more than the lines.
function amountFields(parts: Parts, amount: Amount, role: Role): object {
  const { header, taxes } = parts;
  const own = parts.lines.filter(({ kind }) => kind !== 'tax');
  const subtotal = sum(own.map(line => amount(line.amount)));
  const total = amount(header.total);
  const taxTotal = total - subtotal;
  return {
    taxMode: taxTotal === 0 && taxes.length === 0 ? 'none' : 'exclusive',
    lines: own.map(line => lineFrom(line, { taxes, amount, role })),
    subtotal,
    taxTotal,
    total,
    balance: amount(header.due),
  };
}

/** The fields of the unified document. */
export function documentFrom(parts: Parts, role: Role): object {
  const { header, currency, used } = parts;
  const amount = amountsIn(currency, role.credit);
  return present({
    id: `${role.name}:${header.key}`,
    createdAt: header.created,
    updatedAt: header.modified,
    number: header.number,
    contactId: `${role.contact}:${header.contact}`,
    issueDate: header.date,
    status: STATUS[header.state],
    currency,
    exchangeRate: header.rate,
    reference: header.reference,
    memo: header.memo,
    ...amountFields(parts, amount, role),
    // A credit has uses where a document that is owed has a due date.
    ...(role.credit
      ? { allocations: used.map(part => allocationFrom(part, amount)) }
      : { dueDate: header.dueDate }),
  });
}
