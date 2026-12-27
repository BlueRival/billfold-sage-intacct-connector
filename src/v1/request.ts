// The address of a request. Written from the server and the paths of the OpenAPI definitions:
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi

import type { HttpRequest, JsonValue } from '@billfold/server/connector';

const BASE = 'https://api.intacct.com/ia/api/v1';

const read =
  (root: string) =>
  (path: string, operation: string): HttpRequest => ({
    method: 'GET',
    url: `${BASE}/${root}/${path}`,
    headers: { accept: 'application/json' },
    operation,
    retrySafe: true,
  });

/** A read of one object by its path, for example `company-config/company-preference/setup`. */
export const objectRead = read('objects');

/** A read from a service by its path, for example `company-config/dimensions/list`. */
export const serviceRead = read('services');

/** A query. It is sent with POST and changes nothing. */
export const queryRead = (
  value: Readonly<Record<string, JsonValue>>,
  operation: string,
): HttpRequest => ({
  method: 'POST',
  url: `${BASE}/services/core/query`,
  headers: { accept: 'application/json' },
  body: { kind: 'json', value },
  operation,
  retrySafe: true,
});

interface Write {
  readonly method: 'POST' | 'PATCH' | 'DELETE';
  /** For example `general-ledger/account/12`. */
  readonly path: string;
  readonly body?: Readonly<Record<string, JsonValue>>;
  /** The caller's own name for this one write. The API gives the first answer again for 48 hours. */
  readonly key?: string | undefined;
}

/** Whether a write sent twice does no more than once. A line without a key is added each time. */
const isRepeatable = (method: Write['method'], body: Write['body']): boolean =>
  method === 'DELETE' || (method === 'PATCH' && body?.['lines'] === undefined);

/** A write to an object. One that makes a record is sent again only with a key. */
export const objectWrite = (
  operation: string,
  { method, path, body, key }: Write,
): HttpRequest => ({
  method,
  url: `${BASE}/objects/${path}`,
  headers: {
    accept: 'application/json',
    ...(key === undefined ? {} : { 'idempotency-key': key }),
  },
  ...(body === undefined ? {} : { body: { kind: 'json', value: body } }),
  operation,
  retrySafe: isRepeatable(method, body) || key !== undefined,
});

/** Runs an action of a workflow, for example `accounts-receivable/invoice/reverse`. */
export const workflowRun = (
  operation: string,
  path: string,
  value: Readonly<Record<string, JsonValue>>,
): HttpRequest => ({
  method: 'POST',
  url: `${BASE}/workflows/${path}`,
  headers: { accept: 'application/json' },
  body: { kind: 'json', value },
  operation,
  retrySafe: false,
});
