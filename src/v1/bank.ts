// Finds the ledger account of bank accounts. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Cash management: Checking accounts,
// Savings accounts and Credit card accounts, read 2026-12-27). A payment names its bank account by id
// and does not say which of the three objects holds it, so they are asked one after the other until
// every account is found.

import { ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import { z } from 'zod';
import { namedSource } from './named';
import { allOf } from './reads';

const Bank = z.object({ id: z.string(), account: z.string().optional() });

const BANKS = [
  ['cash-management/checking-account', 'accounting.glAccount.key'],
  ['cash-management/savings-account', 'accounting.glAccount.key'],
  ['cash-management/credit-card-account', 'accounting.offsetGLAccount.key'],
].map(([object = '', account]) =>
  namedSource({ object, type: 'bank_account' }, { id: 'id', account }, Bank),
);

/** The key of the ledger account of each bank account, by the id of the bank account. */
export async function ledgerAccountsOf(
  ctx: CallContext,
  ids: ReadonlySet<string>,
): Promise<Result<ReadonlyMap<string, string | undefined>>> {
  const accounts = new Map<string, string | undefined>();
  for (const source of BANKS) {
    const left = [...ids].filter(id => !accounts.has(id));
    if (left.length === 0) {
      break;
    }
    const found = await allOf(ctx, source, [{ $in: { id: left } }]);
    if (!found.ok) {
      return found;
    }
    for (const { id, account } of found.value) {
      accounts.set(id, account);
    }
  }
  return ok(accounts);
}
