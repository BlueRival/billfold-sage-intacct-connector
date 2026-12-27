// Creates, changes and deletes a record of an object. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (the POST, PATCH and DELETE of each
// object, read 2026-12-27): a create is a POST to the address of the object, a change is a PATCH to the
// address of the record, an action is a POST to the address of the workflow, and each answers with the key alone. So the record is read after each of them.
// A create takes the key of the caller, as the page on idempotency says:
// https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api/api-essentials/bulk-requests
// The same request with the same key gets the first answer again for 48 hours. Until 60 days after it,
// the key is refused with status 409.

import type { CreateOptions } from '@billfold/server';
import { createError, err, ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import { z } from 'zod';
import type { Body } from './map/body';
import { KEY } from './reads';
import type { Get, Source } from './reads';
import { objectWrite, workflowRun } from './request';

const Made = z.object({ 'ia::result': z.object({ key: z.string() }) });

type Named = Pick<Source<never>, 'object' | 'type'>;

interface Making<R> {
  readonly body: Body;
  readonly get: Get<R>;
  readonly options: CreateOptions | undefined;
}

/** Makes a record, and reads it. */
export async function createOne<R>(
  ctx: CallContext,
  { object, type }: Named,
  { body, get, options }: Making<R>,
): Promise<Result<R>> {
  const made = await ctx.http.json(
    objectWrite(`${type}.create`, {
      method: 'POST',
      path: object,
      body,
      key: options?.key,
    }),
    Made,
  );
  return made.ok ? await get(ctx, made.value.value['ia::result'].key) : made;
}

/** Changes a record, and reads it. */
export async function changeOne<R>(
  ctx: CallContext,
  { object, type }: Named,
  {
    key,
    body,
    get,
  }: { readonly key: string; readonly body: Body; readonly get: Get<R> },
): Promise<Result<R>> {
  if (!KEY.test(key)) {
    return err(createError('not_found'));
  }
  const path = `${object}/${key}`;
  // Nothing to change: the API is not asked for it.
  if (Object.keys(body).length === 0) {
    return await get(ctx, key);
  }
  const changed = await ctx.http.json(
    objectWrite(`${type}.update`, { method: 'PATCH', path, body }),
    Made,
  );
  return changed.ok ? await get(ctx, key) : changed;
}

/** Deletes a record of an object. */
export const deleteOf =
  ({ source: { object, type } }: { readonly source: Named }) =>
  async (ctx: CallContext, key: string): Promise<Result<void>> => {
    if (!KEY.test(key)) {
      return err(createError('not_found'));
    }
    const gone = await ctx.http.text(
      objectWrite(`${type}.delete`, {
        method: 'DELETE',
        path: `${object}/${key}`,
      }),
    );
    return gone.ok ? ok(undefined) : gone;
  };

interface Acting<R> {
  readonly source: Named;
  /** For example `reverse`. */
  readonly action: string;
  readonly key: string;
  readonly body: Body;
  readonly get: Get<R>;
}

/** Runs an action of the workflow of a record, and reads the record. */
export async function actOn<R>(
  ctx: CallContext,
  { source: { object, type }, action, key, body, get }: Acting<R>,
): Promise<Result<R>> {
  const done = await ctx.http.json(
    workflowRun(`${type}.${action}`, `${object}/${action}`, body),
    Made,
  );
  return done.ok ? await get(ctx, key) : done;
}
