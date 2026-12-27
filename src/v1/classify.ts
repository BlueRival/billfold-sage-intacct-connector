// What an answer of the API means. Written from (read 2026-12-27):
// - https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api/api-essentials/error-handling
//   (the status codes, and ia::error with a code; the gateway's codes start with GW-)
// - https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api/api-essentials/headers
//   (429 and 503 are limits; the retry-after headers of the throttles count seconds)

import type { Classification, HttpResponse } from '@billfold/server/connector';
import { z } from 'zod';
import { readJson } from '../json';

const SECOND_MS = 1000;

const Fault = z.object({
  'ia::error': z.object({
    code: z.string(),
    // The details of a business error are a list. Those of the gateway are an object.
    details: z
      .array(z.object({ code: z.string() }))
      .optional()
      .catch(undefined),
  }),
});

const WAITS = [
  'x-ia-throttle-limit-retry-after',
  'x-ia-tenant-throttle-limit-retry-after',
] as const;

const BY_STATUS: Readonly<Record<number, Classification>> = {
  401: { kind: 'error', code: 'auth_required' },
  403: { kind: 'error', code: 'permission_denied' },
  404: { kind: 'error', code: 'not_found' },
};

const Seconds = z.coerce.number().int().min(0);

function limited(headers: HttpResponse['headers']): Classification {
  const waits = WAITS.flatMap(name => {
    const seconds = Seconds.safeParse(headers[name] ?? 'none');
    return seconds.success ? [seconds.data] : [];
  });
  return waits.length === 0
    ? { kind: 'retry', reason: 'rate_limited' }
    : {
        kind: 'retry',
        reason: 'rate_limited',
        afterMs: Math.max(...waits) * SECOND_MS,
      };
}

/** The code of the first detail, or of the whole error, or the status when the body has none. */
function codeOf({ status, bodyText }: HttpResponse): string {
  const fault = readJson(bodyText, Fault)?.['ia::error'];
  return fault?.details?.[0]?.code ?? fault?.code ?? String(status);
}

// 400: the request does not fit the schema. 422: the values are not allowed.
const REFUSED = [400, 409, 422];

const refused = (response: HttpResponse): Classification => ({
  kind: 'error',
  vendorCode: codeOf(response),
  ...(REFUSED.includes(response.status)
    ? { code: 'rejected', reason: 'other' }
    : { code: 'internal' }),
});

export function classify(response: HttpResponse): Classification {
  const { status, headers } = response;
  if (status < 400) {
    return { kind: 'ok' };
  }
  if (status === 429) {
    return limited(headers);
  }
  return status >= 500
    ? { kind: 'retry', reason: 'unavailable' }
    : (BY_STATUS[status] ?? refused(response));
}
