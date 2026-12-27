// What this adapter can do with each type of record, in the unified model's terms.
// The reasons for each field are in the header of its handler.

import type { FieldCapability } from '@billfold/server';
import { ACCOUNT_TYPES } from './account';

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

type Written = readonly (readonly [string, Partial<FieldCapability>])[];

/** Fields that are written too, over those that are only read. */
const written = (
  fields: Readonly<Record<string, FieldCapability>>,
  writes: Written,
): Readonly<Record<string, FieldCapability>> => ({
  ...fields,
  ...Object.fromEntries(
    writes.map(([name, how]): [string, FieldCapability] => [
      name,
      { ...READ, create: 'optional', update: 'optional', ...how },
    ]),
  ),
});

// The API gives the first answer to a create again for 48 hours.
const KEYED = { createKeySeconds: 48 * 60 * 60 } as const;

const NEEDED = { create: 'required' } as const;
const ON_CREATE = { create: 'required', update: 'unsupported' } as const;
const ON_UPDATE = { create: 'unsupported' } as const;

const READS = {
  createModes: [],
  // The manual does not say that every change of a record moves its time.
  modifiedSince: 'best_effort',
  optimisticConcurrency: false,
} as const;

export const ACCOUNT = {
  ...READS,
  ...KEYED,
  fields: written(
    readOnly(
      ['id', 'status', 'code', 'name', 'type', 'createdAt', 'updatedAt'],
      ['version', 'description', 'currency', 'parentId', 'taxRateId'],
    ),
    [
      ['status', ON_UPDATE],
      ['code', ON_CREATE],
      ['name', { ...NEEDED, maxLength: 80 }],
      ['type', { ...ON_CREATE, values: ACCOUNT_TYPES }],
    ],
  ),
} as const;

export const ITEM = {
  ...READS,
  ...KEYED,
  fields: written(
    readOnly(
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
    [
      ['status', ON_UPDATE],
      ['code', ON_CREATE],
      ['name', NEEDED],
      ['description', {}],
      ['type', { ...ON_CREATE, values: ['non_inventory'] }],
      ['sales', {}],
      ['sales.unitPrice', {}],
      ['sales.description', {}],
      ['purchase', {}],
      ['purchase.unitPrice', {}],
      ['purchase.description', {}],
    ],
  ),
} as const;

export const CONTACT = {
  ...READS,
  ...KEYED,
  fields: written(
    readOnly(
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
    [
      ['status', ON_UPDATE],
      ['name', NEEDED],
      ['isCustomer', ON_CREATE],
      ['isVendor', ON_CREATE],
      ['companyName', {}],
      ['firstName', {}],
      ['lastName', {}],
      ['email', {}],
      ['phone', {}],
      ['website', {}],
      ['taxNumber', {}],
      ['currency', {}],
      ['accountNumber', { update: 'unsupported' }],
      ['addresses', { ...NEEDED, maxItems: 1 }],
      ['addresses.kind', { ...NEEDED, values: ['billing'] }],
      ['addresses.line1', {}],
      ['addresses.line2', {}],
      ['addresses.line3', {}],
      ['addresses.city', {}],
      ['addresses.region', {}],
      ['addresses.postalCode', {}],
      ['addresses.countryCode', {}],
    ],
  ),
} as const;

export const TAX_RATE = {
  ...READS,
  ...KEYED,
  fields: written(
    readOnly(
      [
        'id',
        'status',
        'name',
        'ratePercent',
        'appliesTo',
        'createdAt',
        'updatedAt',
      ],
      ['version', 'code', 'reportedLikeId'],
    ),
    [
      ['status', ON_UPDATE],
      ['name', ON_CREATE],
      ['ratePercent', NEEDED],
      ['reportedLikeId', { ...NEEDED, read: false }],
    ],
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

const POSTS = { createModes: ['draft', 'posted'] } as const;

// A line needs an account, and every document has a number, unless the company numbers them itself.
const DOCUMENT_WRITES: Written = [
  ['number', {}],
  ['contactId', NEEDED],
  ['issueDate', NEEDED],
  ['currency', NEEDED],
  ['exchangeRate', {}],
  ['taxMode', { ...NEEDED, values: ['exclusive', 'none'] }],
  ['reference', {}],
  ['memo', {}],
  ['lines', NEEDED],
  ['lines.description', {}],
  ['lines.itemId', {}],
  ['lines.accountId', NEEDED],
  ['lines.amount', NEEDED],
  ['lines.taxRateId', {}],
  ['lines.taxAmount', {}],
  ['lines.tracking', NEEDED],
  ['lines.tracking.categoryId', NEEDED],
  ['lines.tracking.optionId', NEEDED],
];

export const OWED = {
  ...READS,
  ...KEYED,
  ...POSTS,
  fields: written(readOnly([...DOCUMENT, 'dueDate'], NOT_IN_DOCUMENT), [
    ...DOCUMENT_WRITES,
    ['dueDate', NEEDED],
  ]),
} as const;

export const CREDIT = {
  ...READS,
  ...KEYED,
  ...POSTS,
  fields: written(
    readOnly(
      [
        ...DOCUMENT,
        'allocations',
        'allocations.documentId',
        'allocations.amount',
        'allocations.date',
      ],
      NOT_IN_DOCUMENT,
    ),
    DOCUMENT_WRITES,
  ),
} as const;

/** A payment or a refund does not change once it is made. */
const paymentWrites = (from: readonly string[]): Written => {
  const optional = { update: 'unsupported' } as const;
  return [
    ['contactId', ON_CREATE],
    ['date', ON_CREATE],
    ['currency', ON_CREATE],
    ['amount', ON_CREATE],
    ['accountId', ON_CREATE],
    ['reference', optional],
    ['memo', optional],
    ['allocations', ON_CREATE],
    ['allocations.documentType', { ...ON_CREATE, values: from }],
    ['allocations.documentId', ON_CREATE],
    ['allocations.amount', ON_CREATE],
  ];
};

const paidFrom = (from: readonly string[]) =>
  ({
    ...READS,
    ...KEYED,
    fields: written(
      readOnly(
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
      paymentWrites(from),
    ),
  }) as const;

const FROM_CUSTOMER = paidFrom(['invoice', 'credit_note']);
const TO_VENDOR = paidFrom(['bill', 'vendor_credit']);
// Only a payment has the day of each use. A refund pays back on its own day.
const USED_ON = readOnly(['allocations.date'], []);
export const PAID = {
  ...FROM_CUSTOMER,
  fields: { ...FROM_CUSTOMER.fields, ...USED_ON },
};
export const PAID_OUT = {
  ...TO_VENDOR,
  fields: { ...TO_VENDOR.fields, ...USED_ON },
};
export const REFUND = paidFrom(['credit_note', 'payment']);

export const JOURNAL_ENTRY = {
  ...READS,
  ...KEYED,
  ...POSTS,
  fields: written(
    readOnly(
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
    [
      ['number', {}],
      ['date', NEEDED],
      ['currency', NEEDED],
      ['exchangeRate', {}],
      ['memo', NEEDED],
      ['lines', NEEDED],
      ['lines.accountId', NEEDED],
      ['lines.side', NEEDED],
      ['lines.amount', NEEDED],
      ['lines.description', {}],
      ['lines.contactId', {}],
      ['lines.tracking', NEEDED],
      ['lines.tracking.categoryId', NEEDED],
      ['lines.tracking.optionId', NEEDED],
    ],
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
