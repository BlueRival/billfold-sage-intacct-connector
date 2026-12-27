// Reads, creates, changes and deletes the accounts of the chart. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (General ledger, Accounts and
// Account categories, read 2026-12-27).
//
// An account says only whether it is on the balance sheet or the income statement, and its normal side.
// Its category, which names one of seven types, is there "only for companies using a QuickStart
// template". Without one, the two decide, and an account on the credit side of the balance sheet is a
// liability, unless it is the one that the year closes into, which is equity. An account whose entries
// come only from payables or receivables is one of these.
//
// So a new account can have only a type that is read back from what an account says. An account of the
// income statement names the account that the year closes into. It is taken from the company, which
// has to have one such account and no more. The id is the account number, and is not changed.

import { Account as UnifiedAccount } from '@billfold/server';
import type { AccountType } from '@billfold/server';
import { createError, err, ok } from '@billfold/server/connector';
import type {
  CallContext,
  HandlerOf,
  Result,
} from '@billfold/server/connector';
import { z } from 'zod';
import { STATUSES, given } from './map/body';
import type { Body } from './map/body';
import { Meta, metaOf, present, statusOf } from './map/common';
import type { Mapped } from './map/common';
import { activeOnly, allOf, getOf, readsOf } from './reads';
import type { Source, Target } from './reads';
import { changeOne, createOne, deleteOf } from './writes';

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

const ACCOUNTS: Target<Account, UnifiedAccount> = {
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
};

const get = getOf(ACCOUNTS);

/** The parts of an account that make each type that can be written. */
const PARTS = {
  current_asset: { accountType: 'balanceSheet', normalBalance: 'debit' },
  current_liability: { accountType: 'balanceSheet', normalBalance: 'credit' },
  accounts_receivable: {
    accountType: 'balanceSheet',
    normalBalance: 'debit',
    alternativeGLAccount: 'receivablesAccount',
  },
  accounts_payable: {
    accountType: 'balanceSheet',
    normalBalance: 'credit',
    alternativeGLAccount: 'payablesAccount',
  },
  income: { accountType: 'incomeStatement', normalBalance: 'credit' },
  expense: { accountType: 'incomeStatement', normalBalance: 'debit' },
} as const;

export const ACCOUNT_TYPES = Object.keys(PARTS);

const partsOf = (type: AccountType): Body | undefined =>
  new Map<string, Body>(Object.entries(PARTS)).get(type);

const refused = (path: string, message: string) =>
  err(createError('unsupported', { issues: [{ path, message }] }));

const CLOSED_TO: Source<Pick<Account, 'key'>> = {
  ...ACCOUNTS.source,
  fields: ['key'],
  schema: z.object({ key: z.string() }),
};

/** How a new account is handled at the end of the year. */
async function closingOf(
  ctx: CallContext,
  { accountType }: Body,
): Promise<Result<Body>> {
  if (accountType === 'balanceSheet') {
    return ok({ closingType: 'nonClosingAccount' });
  }
  const found = await allOf(ctx, CLOSED_TO, [
    { $eq: { closingType: 'closedToAccount' } },
  ]);
  if (!found.ok) {
    return found;
  }
  const [first, ...others] = found.value;
  return first === undefined || others.length > 0
    ? refused(
        'type',
        'The company must have exactly one account that the year closes into.',
      )
    : ok({
        closingType: 'closingAccount',
        closeToGLAccount: { key: first.key },
      });
}

export const accounts = {
  ...readsOf(ACCOUNTS),
  create: async (ctx, { code, name, type }, options) => {
    const parts = partsOf(type);
    if (parts === undefined) {
      return refused('type', 'An account of this type cannot be made.');
    }
    const closing = await closingOf(ctx, parts);
    return closing.ok
      ? await createOne(ctx, ACCOUNTS.source, {
          body: given({ id: code, name, ...parts, ...closing.value }),
          get,
          options,
        })
      : closing;
  },
  update: async (ctx, key, { name, status }) =>
    await changeOne(ctx, ACCOUNTS.source, {
      key,
      body: given({
        name,
        status: status === undefined ? undefined : STATUSES[status],
      }),
      get,
    }),
  delete: deleteOf(ACCOUNTS),
} satisfies HandlerOf<'account'>;
