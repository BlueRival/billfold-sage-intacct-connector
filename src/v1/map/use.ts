// The parts of a payment or a credit that were used for documents.

import type { Amount } from './amount';

/** A part of one payment, credit or advance that was used for a document. */
export interface Use {
  /** The key of the payment, credit or advance. */
  readonly by: string;
  readonly documentId: string;
  readonly amount: string;
  readonly date: string;
}

interface Part {
  readonly documentId: string;
  readonly date: string;
  readonly amount: number;
}

/**
 * One part for each document and day. Sage Intacct has one for each line of a document. A part is
 * positive, whatever the sign of what was used.
 */
export function partsOf(uses: readonly Use[], amount: Amount): readonly Part[] {
  const parts = new Map<string, Part>();
  for (const { documentId, date, amount: text } of uses) {
    const id = `${documentId} ${date}`;
    const before = parts.get(id)?.amount ?? 0;
    parts.set(id, {
      documentId,
      date,
      amount: before + Math.abs(amount(text)),
    });
  }
  return [...parts.values()];
}

/** The unified allocations of a credit. */
export const creditAllocations = (
  uses: readonly Use[],
  amount: Amount,
): readonly object[] => partsOf(uses, amount);
