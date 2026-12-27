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
