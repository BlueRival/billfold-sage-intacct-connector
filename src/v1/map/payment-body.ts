// What a new payment is used for, as payment details. Written from the same pages as payment.ts: a
// detail names one document, and either an amount of money or a credit with the amount used of it. The
// unified payment lists documents and credits side by side, so the credits are given to the documents in
// their order, and money pays the rest.

import type { BillPaymentCreate, PaymentCreate } from '@billfold/server';
import type { Body } from './body';
import { keyIn } from './document-body';

type Allocations = (PaymentCreate | BillPaymentCreate)['allocations'];
type Allocation = Allocations[number];

/** The field with the record, and the field with the amount that is used of it. */
interface Credit {
  readonly field: string;
  readonly amount: string;
}

/** How the details of one kind of payment name documents and credits, by what their ids start with. */
export interface DetailShape {
  readonly documents: Readonly<Record<string, string>>;
  readonly credits: Readonly<Record<string, Credit>>;
}

/** A part of a document that one credit or money pays. */
interface Share {
  readonly document: string;
  readonly credit?: string;
  readonly amount: number;
}

const CREDITS: readonly Allocation['documentType'][] = [
  'credit_note',
  'vendor_credit',
];
export const isCredit = ({ documentType }: Allocation): boolean =>
  CREDITS.includes(documentType);

/** A credit, with what is left of it. */
interface Open {
  readonly documentId: string;
  left: number;
}

/** Gives the credits to the documents. What is left of the credits comes back too. */
function shared(allocations: Allocations) {
  const credits = allocations
    .filter(one => isCredit(one))
    .map(({ documentId, amount }): Open => ({ documentId, left: amount }));
  const shares: Share[] = [];
  for (const { documentId: document, amount } of allocations.filter(
    one => !isCredit(one),
  )) {
    let due: number = amount;
    for (const credit of credits) {
      const used = Math.min(due, credit.left);
      if (used > 0) {
        shares.push({ document, credit: credit.documentId, amount: used });
        credit.left -= used;
        due -= used;
      }
    }
    if (due > 0) {
      shares.push({ document, amount: due });
    }
  }
  return { shares, left: credits.some(({ left }) => left > 0) };
}

const nameIn = (id: string): string => id.slice(0, id.indexOf(':'));

/** The detail of one share, or nothing when the shape has no field for a record. */
function detailTo(
  { documents, credits }: DetailShape,
  { document, credit, amount }: Share,
  amountTo: (amount: number) => string,
): Body | undefined {
  const field = documents[nameIn(document)];
  const from =
    credit === undefined
      ? { field: '', amount: 'paymentAmount' }
      : credits[nameIn(credit)];
  return field === undefined || from === undefined
    ? undefined
    : {
        [field]: { key: keyIn(document) },
        ...(credit === undefined
          ? {}
          : { [from.field]: { key: keyIn(credit) } }),
        txnCurrency: { [from.amount]: amountTo(amount) },
      };
}

/** The details of a payment, or nothing when they cannot say what it is used for. */
export function detailsTo(
  shape: DetailShape,
  allocations: Allocations,
  amountTo: (amount: number) => string,
): readonly Body[] | undefined {
  const { shares, left } = shared(allocations);
  const details = shares.flatMap((share): readonly Body[] => {
    const detail = detailTo(shape, share, amountTo);
    return detail === undefined ? [] : [detail];
  });
  return left || details.length === 0 || details.length < shares.length
    ? undefined
    : details;
}
