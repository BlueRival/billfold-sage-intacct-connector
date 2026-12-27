// What this adapter can do with each type of record, in the unified model's terms.
// The reasons for each field are in the header of its handler.

import type { FieldCapability } from '@billfold/server';

const READ = {
  read: true,
  create: 'unsupported',
  update: 'unsupported',
} as const;

const UNREAD = { ...READ, read: false } as const;

/** Fields that are read and never written, apart from those that are never filled. */
function readOnly(
  read: readonly string[],
  unread: readonly string[],
): Readonly<Record<string, FieldCapability>> {
  return Object.fromEntries([
    ...read.map((name): [string, FieldCapability] => [name, READ]),
    ...unread.map((name): [string, FieldCapability] => [name, UNREAD]),
  ]);
}

const READS = {
  createModes: [],
  // The manual does not say that every change of a record moves its time.
  modifiedSince: 'best_effort',
  optimisticConcurrency: false,
} as const;

export const ACCOUNT = {
  ...READS,
  fields: readOnly(
    ['id', 'status', 'code', 'name', 'type', 'createdAt', 'updatedAt'],
    ['version', 'description', 'currency', 'parentId', 'taxRateId'],
  ),
} as const;

export const ITEM = {
  ...READS,
  fields: readOnly(
    [
      'id',
      'status',
      'code',
      'name',
      'description',
      'type',
      'sales',
      'sales.unitPrice',
      'sales.description',
      'purchase',
      'purchase.unitPrice',
      'purchase.description',
      'quantityOnHand',
      'createdAt',
      'updatedAt',
    ],
    [
      'version',
      'sales.accountId',
      'sales.taxRateId',
      'purchase.accountId',
      'purchase.taxRateId',
    ],
  ),
} as const;

export const CONTACT = {
  ...READS,
  fields: readOnly(
    [
      'id',
      'status',
      'name',
      'isCustomer',
      'isVendor',
      'companyName',
      'firstName',
      'lastName',
      'email',
      'phone',
      'website',
      'taxNumber',
      'currency',
      'accountNumber',
      'addresses',
      'addresses.kind',
      'addresses.line1',
      'addresses.line2',
      'addresses.line3',
      'addresses.city',
      'addresses.region',
      'addresses.postalCode',
      'addresses.country',
      'addresses.countryCode',
      'createdAt',
      'updatedAt',
    ],
    ['version'],
  ),
} as const;

export const TAX_RATE = {
  ...READS,
  fields: readOnly(
    [
      'id',
      'status',
      'name',
      'ratePercent',
      'appliesTo',
      'createdAt',
      'updatedAt',
    ],
    ['version', 'code'],
  ),
} as const;

export const TRACKING_CATEGORY = {
  ...READS,
  // A dimension has no time.
  modifiedSince: 'none',
  fields: readOnly(
    ['id', 'status', 'name', 'kind'],
    ['version', 'createdAt', 'updatedAt'],
  ),
} as const;

export const TRACKING_OPTION = {
  ...READS,
  fields: readOnly(
    [
      'id',
      'status',
      'categoryId',
      'name',
      'parentId',
      'createdAt',
      'updatedAt',
    ],
    ['version'],
  ),
} as const;

const DOCUMENT = [
  'id',
  'createdAt',
  'updatedAt',
  'number',
  'contactId',
  'issueDate',
  'status',
  'currency',
  'exchangeRate',
  'taxMode',
  'reference',
  'memo',
  'lines',
  'lines.id',
  'lines.description',
  'lines.itemId',
  'lines.accountId',
  'lines.amount',
  'lines.taxRateId',
  'lines.taxAmount',
  'lines.tracking',
  'lines.tracking.categoryId',
  'lines.tracking.optionId',
  'subtotal',
  'taxTotal',
  'total',
  'balance',
] as const;
// A line of receivables or payables has an amount, and no quantity or price.
const NOT_IN_DOCUMENT = [
  'version',
  'lines.quantity',
  'lines.unitPrice',
  'lines.discountPercent',
] as const;

export const OWED = {
  ...READS,
  fields: readOnly([...DOCUMENT, 'dueDate'], NOT_IN_DOCUMENT),
} as const;

export const CREDIT = {
  ...READS,
  fields: readOnly(
    [
      ...DOCUMENT,
      'allocations',
      'allocations.documentId',
      'allocations.amount',
      'allocations.date',
    ],
    NOT_IN_DOCUMENT,
  ),
} as const;

export const PAID = {
  ...READS,
  fields: readOnly(
    [
      'id',
      'createdAt',
      'updatedAt',
      'contactId',
      'date',
      'status',
      'currency',
      'exchangeRate',
      'amount',
      'accountId',
      'reference',
      'memo',
      'allocations',
      'allocations.documentType',
      'allocations.documentId',
      'allocations.amount',
      'unallocated',
    ],
    ['version'],
  ),
} as const;

export const JOURNAL_ENTRY = {
  ...READS,
  fields: readOnly(
    [
      'id',
      'createdAt',
      'updatedAt',
      'number',
      'date',
      'currency',
      'exchangeRate',
      'memo',
      'status',
      'lines',
      'lines.id',
      'lines.accountId',
      'lines.side',
      'lines.amount',
      'lines.description',
      'lines.contactId',
      'lines.tracking',
      'lines.tracking.categoryId',
      'lines.tracking.optionId',
    ],
    ['version', 'lines.taxRateId', 'lines.taxAmount'],
  ),
} as const;

export const LEDGER_LINE = {
  operations: ['list'],
  ...READS,
  // It is asked for by its date.
  modifiedSince: 'none',
  fields: readOnly(
    [
      'id',
      'sourceType',
      'sourceId',
      'date',
      'accountId',
      'side',
      'amount',
      'currency',
      'homeAmount',
      'description',
      'contactId',
      'tracking',
      'tracking.categoryId',
      'tracking.optionId',
    ],
    [],
  ),
} as const;
