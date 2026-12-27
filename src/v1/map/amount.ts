// Amounts of records in one currency.

import { toMinorUnits } from '@billfold/server';
import type { CurrencyCode } from '@billfold/server';

/** Reads an amount. One that cannot be read is NaN, which no unified schema takes. */
export type Amount = (text: string) => number;

/** Reads amounts in minor units, turned around for a credit. */
export const amountsIn =
  (currency: CurrencyCode, credit = false): Amount =>
  text => {
    const read = toMinorUnits(text, currency);
    if (!read.ok) {
      return Number.NaN;
    }
    // Adding 0 turns minus zero into zero.
    return (credit ? -read.value : read.value) + 0;
  };

export const sum = (amounts: readonly number[]): number =>
  amounts.reduce((total, amount) => total + amount, 0);
