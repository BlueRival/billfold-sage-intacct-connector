// Reads the documents of receivables and of payables. What is mapped, and the pages it was written
// from, are in map/document.ts. A query for a document cannot give its lines, so the lines of a page of
// documents are read with one more query, then their tax entries, and for credits what they were used
// for. Two objects hold documents, and the id says which: `invoice:<key>` or `adjustment:<key>`. The sign
// of the total decides whether a document is a credit, so each list asks for one sign.

import { CurrencyCode } from '@billfold/server';
import { ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import type { z } from 'zod';
import { company } from './company';
import { usesOf } from './detail';
import type { Ledger } from './detail';
import type { Mapped } from './map/common';
import { documentFrom } from './map/document';
import type { Header, Line, Parts, Role, TaxEntry } from './map/document';
import { allOf, namedReads } from './reads';
import type { Filter, Reads, Source, Target } from './reads';

/** One object that holds documents, with the objects of its lines and of their tax entries. */
export interface Kind {
  readonly header: Source<Header>;
  /** The field with the total. */
  readonly total: string;
  readonly line: Source<Line>;
  /** The field of a line that holds the key of its document. */
  readonly lineOf: string;
  readonly tax: Source<TaxEntry>;
  /** The field of a tax entry that holds the key of its line. */
  readonly taxOf: string;
  readonly ledger: Ledger;
  /** The field of a payment detail that holds the key of a credit of this object. */
  readonly creditOf: string;
  readonly role: Omit<Role, 'credit'>;
}

export const META = {
  key: 'key',
  created: 'audit.createdDateTime',
  modified: 'audit.modifiedDateTime',
} as const;

export const DIMENSIONS = {
  item: 'dimensions.item.key',
  department: 'dimensions.department.key',
  location: 'dimensions.location.key',
  class: 'dimensions.class.key',
  project: 'dimensions.project.key',
} as const;

const inKeys = (
  field: string,
  records: readonly { readonly key: string }[],
): readonly Filter[] => [{ $in: { [field]: records.map(({ key }) => key) } }];

type Rest = Omit<Parts, 'header' | 'currency'>;

interface Asked {
  readonly kind: Kind;
  readonly credit: boolean;
  readonly headers: readonly Header[];
}

/** The lines of the documents, the tax entries of the lines, and what the credits were used for. */
async function restOf(
  ctx: CallContext,
  { kind, credit, headers }: Asked,
): Promise<Result<Rest>> {
  const lines = await allOf(ctx, kind.line, inKeys(kind.lineOf, headers));
  if (!lines.ok) {
    return lines;
  }
  const taxes =
    lines.value.length === 0
      ? ok([])
      : await allOf(ctx, kind.tax, inKeys(kind.taxOf, lines.value));
  if (!taxes.ok) {
    return taxes;
  }
  const used = credit
    ? await usesOf(ctx, kind.ledger, inKeys(kind.creditOf, headers))
    : ok([]);
  return used.ok
    ? ok({ lines: lines.value, taxes: taxes.value, used: used.value })
    : used;
}

/** The currency of each document. The one of the company is read only when a document names none. */
async function currenciesOf(
  ctx: CallContext,
  headers: readonly Header[],
): Promise<Result<(header: Header) => string>> {
  if (headers.every(({ currency }) => currency !== undefined)) {
    return ok(({ currency = '' }) => currency);
  }
  const found = await company.get(ctx);
  return found.ok
    ? ok(({ currency = found.value.homeCurrency }) => currency)
    : found;
}

/** What was read for one document, without the rest of the page. */
function ownOf({ key }: Header, { lines, taxes, used }: Rest): Rest {
  const own = lines.filter(line => line.document === key);
  const keys = new Set(own.map(line => line.key));
  return {
    lines: own,
    taxes: taxes.filter(({ line }) => keys.has(line)),
    used: used.filter(({ credit }) => credit === key),
  };
}

/** Maps one document of a page. */
const mapWith =
  <R>(rest: Rest, role: Role, schema: z.ZodType<R>) =>
  (header: Header, currencyText: string): Mapped<R> => {
    const currency = CurrencyCode.safeParse(currencyText).data;
    return currency === undefined
      ? undefined
      : schema.safeParse(
          documentFrom({ header, currency, ...ownOf(header, rest) }, role),
        ).data;
  };

const completeWith =
  <R>(
    { kind, credit }: Omit<Asked, 'headers'>,
    schema: z.ZodType<R>,
  ): Target<Header, R>['complete'] =>
  async (ctx, headers) => {
    if (headers.length === 0) {
      return ok([]);
    }
    const currencies = await currenciesOf(ctx, headers);
    if (!currencies.ok) {
      return currencies;
    }
    const rest = await restOf(ctx, { kind, credit, headers });
    if (!rest.ok) {
      return rest;
    }
    const map = mapWith(rest.value, { ...kind.role, credit }, schema);
    return ok(headers.map(header => map(header, currencies.value(header))));
  };

/** The documents of several objects that are credits, or those that are not. */
export const documentsOf = <R>(
  kinds: readonly Kind[],
  credit: boolean,
  schema: z.ZodType<R>,
): Reads<R> =>
  namedReads(
    kinds.map((kind): readonly [string, Target<Header, R>] => [
      kind.role.name,
      {
        source: kind.header,
        only: [{ [credit ? '$lt' : '$gte']: { [kind.total]: '0' } }],
        filtersOf: () => [],
        complete: completeWith({ kind, credit }, schema),
      },
    ]),
  );
