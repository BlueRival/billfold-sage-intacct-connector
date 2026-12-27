// Reads payment details: which payment, credit or advance was used for which document, and how much of
// it. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Accounts receivable and Accounts
// payable, Payment details, read 2026-12-27) and from "Owning (parent) objects" in
// https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api/api-essentials/query-service: a query
// for details can ask for the state of their payment. A payment that is a draft or was reversed uses
// nothing.

import { ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import { z } from 'zod';
import type { Used } from './map/document';
import { namedSource } from './named';
import { allOf } from './reads';
import type { Filter, Source } from './reads';

const Text = z.string().optional();
const Detail = z.object({
  key: z.string(),
  state: Text,
  date: Text,
  document: Text,
  adjustment: Text,
  creditAdjustment: Text,
  creditDocument: Text,
  adjustmentAmount: Text,
  documentAmount: Text,
});
type Detail = z.infer<typeof Detail>;

/** Where the details of receivables or of payables are, and how their documents are named. */
export interface Ledger {
  readonly source: Source<Detail>;
  /** What the id of an invoice or a bill starts with. */
  readonly document: string;
}

export const RECEIVABLES: Ledger = {
  source: namedSource(
    { object: 'accounts-receivable/payment-detail', type: 'payment_detail' },
    {
      key: 'key',
      state: 'arPayment.state',
      date: 'paymentDate',
      document: 'arInvoice.key',
      adjustment: 'positiveAdjustment.key',
      creditAdjustment: 'arAdjustment.key',
      creditDocument: 'negativeInvoice.key',
      adjustmentAmount: 'txnCurrency.adjustmentAmount',
      documentAmount: 'txnCurrency.negativeInvoiceAmount',
    },
    Detail,
  ),
  document: 'invoice',
};

const NOT_IN_EFFECT: readonly (string | undefined)[] = [
  'draft',
  'reversed',
  'reversal',
];

/** The document that a detail pays: an invoice or a bill, else an adjustment that raised what is owed. */
function paidId(
  { document, adjustment }: Detail,
  ledger: Ledger,
): string | undefined {
  if (document !== undefined) {
    return `${ledger.document}:${document}`;
  }
  return adjustment === undefined ? undefined : `adjustment:${adjustment}`;
}

function usedFrom(detail: Detail, ledger: Ledger): readonly Used[] {
  const { state, date, creditAdjustment, creditDocument } = detail;
  const documentId = paidId(detail, ledger);
  const [credit, amount] =
    creditAdjustment === undefined
      ? [creditDocument, detail.documentAmount]
      : [creditAdjustment, detail.adjustmentAmount];
  return credit === undefined ||
    amount === undefined ||
    documentId === undefined ||
    NOT_IN_EFFECT.includes(state)
    ? []
    : [{ credit, amount, date, documentId }];
}

/** Everything that the credits which pass the filters were used for. */
export async function usesOf(
  ctx: CallContext,
  ledger: Ledger,
  filters: readonly Filter[],
): Promise<Result<readonly Used[]>> {
  const details = await allOf(ctx, ledger.source, filters);
  return details.ok
    ? ok(details.value.flatMap(detail => usedFrom(detail, ledger)))
    : details;
}
