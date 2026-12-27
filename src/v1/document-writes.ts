// Creates, changes, voids and deletes documents. The bodies, and the pages they were written from, are
// in map/document-body.ts.
// - A document is made as a draft or posted. A PATCH cannot change that, so a draft is posted with the
//   action `submit`. A company that asks for approval holds it until then.
// - A posted document is voided with the action `reverse`, which needs a date, for a bill one after its
//   own. The books of the month of the document can be closed, so that is today, or the day after the
//   document when that is later.
// - The manual requires the id of the customer or vendor, and a unified id holds its key, so the id is
//   read first.

import type {
  CreateOptions,
  CreditNote,
  Invoice,
  InvoiceCreate,
  InvoiceUpdate,
} from '@billfold/server';
import { createError, err, ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import type { Kind } from './document';
import { given } from './map/body';
import type { Body } from './map/body';
import { isTracked, lineTo, withoutLine } from './map/document-body';
import type { Get } from './reads';
import { contactIdOf, taxSolutionOf } from './references';
import { actOn, changeOne, createOne } from './writes';

/** One object for documents, for credits or for the others, with its read by key. */
export interface Place<R> {
  readonly kind: Kind;
  readonly credit: boolean;
  readonly get: Get<R>;
}

type Stored = Invoice | CreditNote;

/** The fields to write, with the currency of the document. A credit has no due date. */
type Fields = InvoiceUpdate &
  Pick<InvoiceCreate, 'currency'> & {
    /** The lines that the document has, which the new ones replace. */
    readonly old?: Stored['lines'];
  };

const refused = (path: string, message: string) =>
  err(createError('unsupported', { issues: [{ path, message }] }));

/** Why lines cannot be written. */
function linesRefused(
  { taxMode }: Fields,
  lines: InvoiceCreate['lines'],
): ReturnType<typeof refused> | undefined {
  if (taxMode === 'none' && lines.some(line => line.taxRateId !== undefined)) {
    return refused('taxMode', 'A document without tax has no tax rates.');
  }
  const hasLoneTax = lines.some(
    ({ taxRateId, taxAmount = 0 }) =>
      taxRateId === undefined && taxAmount !== 0,
  );
  if (hasLoneTax) {
    return refused('lines.taxAmount', 'A tax amount needs its tax rate.');
  }
  return lines.every(({ tracking }) => tracking.every(one => isTracked(one)))
    ? undefined
    : refused('lines.tracking', 'There is no such tracking option.');
}

type Target = Pick<Place<never>, 'kind' | 'credit'>;

/** The new lines, after the removal of those that the document has. */
const replacing = (
  { kind: { shape }, credit }: Target,
  { currency, old = [] }: Fields,
  lines: InvoiceCreate['lines'],
): readonly Body[] => [
  ...old.map(line => withoutLine(line)),
  ...lines.map(lineTo({ shape, currency, credit })),
];

/** The lines to send, and the tax solution that their taxes belong to. */
async function linesOf(
  ctx: CallContext,
  place: Target,
  fields: Fields,
): Promise<Result<Body>> {
  const { lines } = fields;
  if (lines === undefined) {
    return ok({});
  }
  const no = linesRefused(fields, lines);
  if (no !== undefined) {
    return no;
  }
  const solution = await taxSolutionOf(
    ctx,
    place.kind.role.tax,
    lines.flatMap(({ taxRateId }) => taxRateId ?? []),
  );
  return solution.ok
    ? ok(
        given({
          taxSolution:
            solution.value === undefined ? undefined : { key: solution.value },
          lines: replacing(place, fields, lines),
        }),
      )
    : solution;
}

async function bodyOf<R>(
  ctx: CallContext,
  place: Place<R>,
  fields: Fields,
): Promise<Result<Body>> {
  const { shape, role } = place.kind;
  const contact =
    fields.contactId === undefined
      ? ok(undefined)
      : await contactIdOf(ctx, role.contact, fields.contactId);
  if (!contact.ok) {
    return contact;
  }
  const lines = await linesOf(ctx, place, fields);
  return lines.ok
    ? ok({
        ...shape.head({
          number: fields.number,
          contact: contact.value,
          date: fields.issueDate,
          dueDate: fields.dueDate,
          currency: fields.currency,
          rate: fields.exchangeRate,
          reference: fields.reference,
          memo: fields.memo,
        }),
        ...lines.value,
      })
    : lines;
}

export const createIn =
  <R>(place: Place<R>) =>
  async (
    ctx: CallContext,
    input: InvoiceCreate,
    options?: CreateOptions,
  ): Promise<Result<R>> => {
    const body = await bodyOf(ctx, place, input);
    return body.ok
      ? await createOne(ctx, place.kind.header, {
          body: { ...body.value, state: input.post ? 'posted' : 'draft' },
          get: place.get,
          options,
        })
      : body;
  };

/** Why a change cannot be written to the document as it is. */
function changeRefused(
  { post, taxMode, lines }: InvoiceUpdate,
  now: Stored,
): ReturnType<typeof refused> | undefined {
  if (post === false && now.status !== 'draft') {
    return refused('post', 'A document in the books cannot be a draft again.');
  }
  return taxMode !== undefined && taxMode !== now.taxMode && lines === undefined
    ? refused('taxMode', 'The tax mode changes only together with the lines.')
    : undefined;
}

const submit = <R>({ kind, get }: Place<R>, key: string) => ({
  action: 'submit',
  body: { key },
  key,
  get,
  source: kind.header,
});

/** Changes a document that is read already. */
async function changeFrom<R extends Stored>(
  ctx: CallContext,
  place: Place<R>,
  { key, now, changes }: Change,
): Promise<Result<R>> {
  const { currency, lines: old } = now;
  const body = await bodyOf(ctx, place, { currency, ...changes, old });
  return body.ok
    ? await changeOne(ctx, place.kind.header, {
        key,
        body: body.value,
        get: place.get,
      })
    : body;
}
interface Change {
  readonly key: string;
  readonly now: Stored;
  readonly changes: InvoiceUpdate;
}

export const updateIn =
  <R extends Stored>(place: Place<R>) =>
  async (
    ctx: CallContext,
    key: string,
    changes: InvoiceUpdate,
  ): Promise<Result<R>> => {
    const now = await place.get(ctx, key);
    if (!now.ok) {
      return now;
    }
    const no = changeRefused(changes, now.value);
    if (no !== undefined) {
      return no;
    }
    const changed = await changeFrom(ctx, place, {
      key,
      now: now.value,
      changes,
    });
    return changed.ok && changes.post === true && now.value.status === 'draft'
      ? await actOn(ctx, submit(place, key))
      : changed;
  };

const DAY_MS = 86_400_000;

/** Today, or the day after this one when that is later. */
function dayAfter(ctx: CallContext, date: string): string {
  const next = Date.parse(date) + DAY_MS;
  return new Date(Math.max(ctx.clock.now(), next)).toISOString().slice(0, 10);
}

export const voidIn =
  <R extends Stored>({ kind, get }: Place<R>) =>
  async (ctx: CallContext, key: string): Promise<Result<R>> => {
    const now = await get(ctx, key);
    if (!now.ok || now.value.status === 'void') {
      return now;
    }
    return await actOn(ctx, {
      source: kind.header,
      action: 'reverse',
      key,
      body: { key, [kind.reversal]: dayAfter(ctx, now.value.issueDate) },
      get,
    });
  };
