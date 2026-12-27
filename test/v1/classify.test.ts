import { describe, expect, it } from 'vitest';
import { classify } from '../../src/v1/classify';

const fault = (code: string, details?: object): string =>
  JSON.stringify({ 'ia::error': { code, message: 'Refused.', details } });

describe('an answer of the API', () => {
  it.each([
    [200, '{}', { kind: 'ok' }],
    [401, '', { kind: 'error', code: 'auth_required' }],
    [403, '', { kind: 'error', code: 'permission_denied' }],
    [404, '', { kind: 'error', code: 'not_found' }],
    [
      422,
      fault('operationFailed', [{ code: 'BL01001973' }]),
      {
        kind: 'error',
        code: 'rejected',
        reason: 'other',
        vendorCode: 'BL01001973',
      },
    ],
    [
      400,
      fault('GW-0011', { requestId: 'r-1' }),
      {
        kind: 'error',
        code: 'rejected',
        reason: 'other',
        vendorCode: 'GW-0011',
      },
    ],
    [405, 'no JSON', { kind: 'error', code: 'internal', vendorCode: '405' }],
    [
      409,
      '{}',
      { kind: 'error', code: 'rejected', reason: 'other', vendorCode: '409' },
    ],
    [503, '', { kind: 'retry', reason: 'unavailable' }],
  ])('%d %s', (status, bodyText, meaning) => {
    expect(classify({ status, bodyText, headers: {} })).toEqual(meaning);
  });

  it('waits as long as the slower of the two limits says', () => {
    const answer = { status: 429, bodyText: '' };
    expect(
      classify({
        ...answer,
        headers: {
          'x-ia-throttle-limit-retry-after': '2',
          'x-ia-tenant-throttle-limit-retry-after': '60',
        },
      }),
    ).toEqual({ kind: 'retry', reason: 'rate_limited', afterMs: 60_000 });
    expect(classify({ ...answer, headers: {} })).toEqual({
      kind: 'retry',
      reason: 'rate_limited',
    });
  });
});
