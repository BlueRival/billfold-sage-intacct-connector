// The body of a write of a document. Written from the same pages as document.ts, and
// https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api/api-essentials/owned-objects:
// - in a PATCH of a document, a line without a key is added, and one with a key and the operation
//   `delete` is taken away, all of it or nothing. The lines that are sent replace those there;
// - the amounts of a credit are below zero, so they are turned around;
// - a line with tax names its tax detail, and the document the tax solution of it. Without an amount
//   the API works out the tax.

import { fromMinorUnits } from '@billfold/server';
import type {
  CurrencyCode,
  DocumentLineWrite,
  TrackingRef,
} from '@billfold/server';
import { TRACKED } from '../dimensions';
import { given, group } from './body';
import type { Body } from './body';

/** The fields of a document apart from its lines, for every object that holds documents. */
export interface Head {
  readonly number?: string | undefined;
  /** The id of the customer or vendor, not its key. */
  readonly contact?: string | undefined;
  readonly date?: string | undefined;
  readonly dueDate?: string | undefined;
  readonly currency?: string | undefined;
  readonly rate?: string | undefined;
  readonly reference?: string | undefined;
  readonly memo?: string | undefined;
}

/** How the bodies of one object differ from those of the others. */
export interface Shape {
  readonly head: (head: Head) => Body;
  readonly amount: (amount: string, currency: CurrencyCode) => Body;
  /** The field of a tax entry that names the tax detail. */
  readonly detail: 'orderEntryTaxDetail' | 'purchasingTaxDetail';
}

export const refTo = (field: 'id' | 'key', value?: string): Body | undefined =>
  group({ [field]: value });

export const rateTo = (rate?: string): number | undefined =>
  rate === undefined ? undefined : Number(rate);

/** The key in an id such as `vendor:51` or `department:11`. */
export const keyIn = (id: string): string => id.slice(id.indexOf(':') + 1);

/** Whether a reference names an option of a dimension that is read as tracking. */
export const isTracked = ({ categoryId, optionId }: TrackingRef): boolean =>
  categoryId in TRACKED && optionId.startsWith(`${categoryId}:`);

/** The dimensions that the tracking of a line names. */
export const trackingTo = (tracking: DocumentLineWrite['tracking']): Body =>
  Object.fromEntries(
    tracking.map(({ categoryId, optionId }) => [
      categoryId,
      { key: keyIn(optionId) },
    ]),
  );

export interface LineSetting {
  readonly shape: Shape;
  readonly currency: CurrencyCode;
  readonly credit: boolean;
}

const amountTo = (
  amount: number,
  { currency, credit }: LineSetting,
): string => {
  // Adding 0 turns minus zero into zero.
  const text = fromMinorUnits((credit ? -amount : amount) + 0, currency);
  return text.ok ? text.value : '';
};

const taxTo = (
  { taxRateId, taxAmount }: DocumentLineWrite,
  setting: LineSetting,
) =>
  taxRateId === undefined
    ? undefined
    : [
        given({
          [setting.shape.detail]: { key: keyIn(taxRateId) },
          txnTaxAmount:
            taxAmount === undefined ? undefined : amountTo(taxAmount, setting),
        }),
      ];

export const lineTo =
  (setting: LineSetting) =>
  (line: DocumentLineWrite): Body =>
    given({
      ...setting.shape.amount(amountTo(line.amount, setting), setting.currency),
      glAccount: refTo('key', line.accountId),
      memo: line.description,
      dimensions: group({
        ...trackingTo(line.tracking),
        item: refTo('key', line.itemId),
      }),
      taxEntries: taxTo(line, setting),
    });

/** Takes away a line that a document has. */
export const withoutLine = ({ id }: { readonly id?: string }): Body => ({
  ...given({ key: id }),
  'ia::operation': 'delete',
});
