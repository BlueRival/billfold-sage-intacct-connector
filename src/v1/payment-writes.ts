// Creates and voids payments. The details, and the pages they were written from, are in
// map/payment-body.ts.
// - The unified payment names a ledger account, and the API a bank account. So the bank account with
//   that ledger account is looked for. Money from a customer can also wait in an account for undeposited
//   funds, which is a ledger account.
// - The API wants a payment method, and the unified payment has none. `eft` is the one for money that was
//   moved by a bank, and does not make the system print a check.
// - Money that is for no document is an advance, which needs an account of its own, so it is refused.

import type {
  BillPayment,
  BillPaymentCreate,
  CreateOptions,
  Payment,
  PaymentCreate,
  Refund,
} from '@billfold/server';
import { fromMinorUnits } from '@billfold/server';
import { createError, err, ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import { bankWith } from './bank';
import type { Body } from './map/body';
import { detailsTo, isCredit } from './map/payment-body';
import type { DetailShape } from './map/payment-body';
import type { Get, Source } from './reads';
import { contactIdOf, idOf } from './references';
import { createOne, reverse } from './writes';

type Input = PaymentCreate | BillPaymentCreate;

/** What the body of a payment is made of. */
export interface PaidHead {
  /** The id of the customer or vendor. */
  readonly contact: string;
  readonly bank: string | undefined;
  /** The number of the ledger account, when no bank account has it. */
  readonly account: string | undefined;
  readonly date: string;
  readonly currency: string;
  readonly reference: string | undefined;
  readonly memo: string | undefined;
  readonly details: readonly Body[];
  /** What is left over, or nothing. */
  readonly over: string | undefined;
}

/** How new payments of one kind are written. */
export interface PaidShape {
  readonly head: (head: PaidHead) => Body;
  readonly details: DetailShape;
  /** Whether money can wait in a ledger account, and whether more can be paid than is owed. */
  readonly isLoose: boolean;
}

export interface NewPaid<R> {
  readonly source: Pick<Source<never>, 'object' | 'type'>;
  readonly contact: 'customer' | 'vendor';
  readonly shape: PaidShape;
  readonly get: Get<R>;
}

const refused = (path: string, message: string) =>
  err(createError('unsupported', { issues: [{ path, message }] }));

type Holder = Pick<PaidHead, 'bank' | 'account'>;

const NO_HOLDER = err(
  createError('rejected', {
    reason: 'account_not_allowed',
    issues: [{ path: 'accountId', message: 'It is not a bank account.' }],
  }),
);

/** The bank account, or the number of the account for undeposited funds, that has the money. */
export async function holderOf(
  ctx: CallContext,
  accountId: string | undefined,
  isLoose: boolean,
): Promise<Result<Holder>> {
  if (accountId === undefined) {
    return NO_HOLDER;
  }
  const bank = await bankWith(ctx, accountId);
  if (!bank.ok) {
    return bank;
  }
  if (bank.value !== undefined) {
    return ok({ bank: bank.value, account: undefined });
  }
  const account = isLoose
    ? await idOf(ctx, 'general-ledger/account', accountId)
    : ok(undefined);
  if (!account.ok) {
    return account;
  }
  return account.value === undefined
    ? NO_HOLDER
    : ok({ bank: undefined, account: account.value });
}

type Used = Pick<PaidHead, 'details' | 'over'>;

/** What the payment is used for, and what is left of it. */
function usedFor(
  { details, isLoose }: PaidShape,
  { allocations, amount, currency }: Input,
): Result<Used> {
  const text = (minor: number): string => {
    const read = fromMinorUnits(minor, currency);
    return read.ok ? read.value : '';
  };
  const found = detailsTo(details, allocations, text);
  if (found === undefined) {
    return refused(
      'allocations',
      'A payment must be for documents, with credits up to what they owe.',
    );
  }
  const paid = allocations.reduce(
    (sum, one) => sum + (isCredit(one) ? -one.amount : one.amount),
    0,
  );
  const over = amount - paid;
  return over > 0 && !isLoose
    ? refused('amount', 'The payment is more than what it is used for.')
    : ok({ details: found, over: over > 0 ? text(over) : undefined });
}

export const payWith =
  <R>({ source, contact: role, shape, get }: NewPaid<R>) =>
  async (
    ctx: CallContext,
    input: Input,
    options?: CreateOptions,
  ): Promise<Result<R>> => {
    const used = usedFor(shape, input);
    if (!used.ok) {
      return used;
    }
    const contact = await contactIdOf(ctx, role, input.contactId);
    if (!contact.ok) {
      return contact;
    }
    const holder = await holderOf(ctx, input.accountId, shape.isLoose);
    if (!holder.ok) {
      return holder;
    }
    const { date, currency, reference, memo } = input;
    const body = shape.head({
      ...used.value,
      ...holder.value,
      contact: contact.value,
      date,
      currency,
      reference,
      memo,
    });
    return await createOne(ctx, source, { body, get, options });
  };

interface Takeback<R> {
  readonly source: Pick<Source<never>, 'object' | 'type'>;
  readonly reversal: string;
  readonly get: Get<R>;
}

export const takeBack =
  <R extends Payment | BillPayment | Refund>({
    source,
    reversal,
    get,
  }: Takeback<R>) =>
  async (ctx: CallContext, key: string): Promise<Result<R>> => {
    const now = await get(ctx, key);
    return !now.ok || now.value.status === 'void'
      ? now
      : await reverse(ctx, {
          source,
          key,
          get,
          reversal,
          date: now.value.date,
        });
  };
