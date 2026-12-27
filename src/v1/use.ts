// Reads payment details: which payment, credit or advance was used for which document, and how much of
// it. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Accounts receivable and Accounts
// payable, Payment details, read 2026-12-27) and from "Owning (parent) objects" in
// https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api/api-essentials/query-service: a query
// for details can ask for the state of their payment. A payment that is not made yet or was taken back
// uses nothing.

import { ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import { z } from 'zod';
import type { Use } from './map/use';
import { namedSource } from './named';
import { allOf } from './reads';
import type { Source } from './reads';

const Text = z.string().optional();
const Detail = z.object({
  key: z.string(),
  state: Text,
  date: z.string(),
  document: Text,
  adjustment: Text,
  by: Text,
  amount: Text,
});
type Detail = z.infer<typeof Detail>;

/** The details in which one kind of record, such as payments or advances, was used. */
export interface Uses {
  readonly source: Source<Detail>;
  /** The field that holds the key of the record that was used. */
  readonly by: string;
  /** What the id of an invoice or a bill starts with. */
  readonly document: string;
}

/** The uses of a kind of receivables record: the field with its key and the field with the amount. */
export const receivableUses = (by: string, amount: string): Uses => ({
  source: namedSource(
    { object: 'accounts-receivable/payment-detail', type: 'payment_detail' },
    {
      key: 'key',
      state: 'arPayment.state',
      date: 'paymentDate',
      document: 'arInvoice.key',
      adjustment: 'positiveAdjustment.key',
      by,
      amount,
    },
    Detail,
  ),
  by,
  document: 'invoice',
});

/** The uses of a kind of payables record: the field with its key and the field with the amount. */
export const payableUses = (by: string, amount: string): Uses => ({
  source: namedSource(
    { object: 'accounts-payable/payment-detail', type: 'bill_payment_detail' },
    {
      key: 'key',
      state: 'apPayment.state',
      date: 'paymentDate',
      document: 'bill.key',
      adjustment: 'apCreditAdjustment.key',
      by,
      amount,
    },
    Detail,
  ),
  by,
  document: 'bill',
});

const NOT_IN_EFFECT: readonly (string | undefined)[] = [
  // Not paid yet.
  'draft',
  'submitted',
  'partiallyApproved',
  'approved',
  'declined',
  // Taken back.
  'reversed',
  'reversal',
  'voided',
  'printVoided',
];

/** The document that a detail pays: an invoice or a bill, else an adjustment that raised what is owed. */
function paidId(
  { document, adjustment }: Detail,
  name: string,
): string | undefined {
  if (document !== undefined) {
    return `${name}:${document}`;
  }
  return adjustment === undefined ? undefined : `adjustment:${adjustment}`;
}

function useFrom(detail: Detail, name: string): readonly Use[] {
  const { state, date, by, amount } = detail;
  const documentId = paidId(detail, name);
  return by === undefined ||
    amount === undefined ||
    documentId === undefined ||
    NOT_IN_EFFECT.includes(state)
    ? []
    : [{ by, amount, date, documentId }];
}

/** Everything that the records with these keys were used for. */
export async function usesOf(
  ctx: CallContext,
  { source, by, document }: Uses,
  records: readonly { readonly key: string }[],
): Promise<Result<readonly Use[]>> {
  const details = await allOf(ctx, source, [
    { $in: { [by]: records.map(({ key }) => key) } },
  ]);
  return details.ok
    ? ok(details.value.flatMap(detail => useFrom(detail, document)))
    : details;
}
