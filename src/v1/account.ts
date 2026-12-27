// Reads the chart of accounts. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (General ledger, Accounts and
// Account categories, read 2026-12-27).
//
// An account says only whether it is on the balance sheet or the income statement, and its normal side.
// Its category, which names one of seven types, is there "only for companies using a QuickStart
// template". Without one, the two decide, and an account on the credit side of the balance sheet is a
// liability, unless it is the one that the year closes into, which is equity. An account whose entries
// come only from payables or receivables is one of these.

import { Account as UnifiedAccount } from '@billfold/server';
import type { AccountType } from '@billfold/server';
import { ok } from '@billfold/server/connector';
import { z } from 'zod';
import { Meta, metaOf, present, statusOf } from './map/common';
import type { Mapped } from './map/common';
import { activeOnly, allOf, readsOf } from './reads';
import type { Source } from './reads';

const Account = z.object({
  ...Meta,
  id: z.string(),
  name: z.string(),
  status: z.string(),
  accountType: z.enum(['balanceSheet', 'incomeStatement']),
  normalBalance: z.enum(['debit', 'credit']),
  closingType: z.enum([
    'nonClosingAccount',
    'closingAccount',
    'closedToAccount',
  ]),
  alternativeGLAccount: z
    .enum(['none', 'payablesAccount', 'receivablesAccount'])
    .nullish(),
  category: z.string().nullish(),
});
type Account = z.infer<typeof Account>;

const Category = z.object({
  id: z.string(),
  accountType: z.enum([
    'asset',
    'liability',
    'equity',
    'income',
    'costOfRevenue',
    'expense',
    'other',
  ]),
});
type Category = z.infer<typeof Category>;

const CATEGORIES: Source<Category> = {
  object: 'general-ledger/account-category',
  type: 'account_category',
  fields: Object.keys(Category.shape),
  schema: Category,
};

const BY_CATEGORY: Readonly<
  Record<Category['accountType'], AccountType | undefined>
> = {
  asset: 'current_asset',
  liability: 'current_liability',
  equity: 'equity',
  income: 'income',
  costOfRevenue: 'cost_of_sales',
  expense: 'expense',
  // It can be on either side, so the account itself decides.
  other: undefined,
};

const BY_SIDE = {
  balanceSheet: { debit: 'current_asset', credit: 'current_liability' },
  incomeStatement: { debit: 'expense', credit: 'income' },
} as const;

const BY_LEDGER = {
  payablesAccount: 'accounts_payable',
  receivablesAccount: 'accounts_receivable',
} as const;

function typeOf(
  account: Account,
  categories: readonly Category[],
): AccountType {
  const { alternativeGLAccount: ledger, closingType } = account;
  if (ledger === 'payablesAccount' || ledger === 'receivablesAccount') {
    return BY_LEDGER[ledger];
  }
  if (closingType === 'closedToAccount') {
    return 'equity';
  }
  const category = categories.find(({ id }) => id === account.category);
  return (
    (category === undefined ? undefined : BY_CATEGORY[category.accountType]) ??
    BY_SIDE[account.accountType][account.normalBalance]
  );
}

const accountFrom = (
  account: Account,
  categories: readonly Category[],
): Mapped<UnifiedAccount> =>
  UnifiedAccount.safeParse(
    present({
      ...metaOf(account),
      status: statusOf(account.status),
      code: account.id,
      name: account.name,
      type: typeOf(account, categories),
    }),
  ).data;

export const accounts = readsOf({
  source: {
    object: 'general-ledger/account',
    type: 'account',
    fields: Object.keys(Account.shape),
    schema: Account,
  },
  filtersOf: activeOnly,
  complete: async (ctx, records) => {
    const isGrouped = records.some(
      ({ category }) => category !== undefined && category !== null,
    );
    const categories = isGrouped ? await allOf(ctx, CATEGORIES) : ok([]);
    return categories.ok
      ? ok(records.map(record => accountFrom(record, categories.value)))
      : categories;
  },
});
