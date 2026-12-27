import { RemoteId, TaxRateCreate, TaxRateUpdate } from '@billfold/server';
import type { Result } from '@billfold/server';
import type { HttpResponse } from '@billfold/server/connector';
import { describe, expect, it } from 'vitest';
import { taxRates } from '../../src/v1/tax';
import { callContext, mockHttp, pageOf, reply } from '../mock';

const DOWN = reply({}, 503);
const NONE = pageOf([]);
const MADE = reply({ 'ia::result': { key: '31' } });
const PLACE = pageOf([
  {
    taxUniqueId: 'DE.VAT',
    reverseCharge: true,
    germanTaxDetailKey: 7,
    'purchaseGLAccount.key': '57',
  },
]);
const id = RemoteId.parse('purchases:31');

const codeOf = <T>(found: Result<T>): string =>
  found.ok ? '' : found.error.code;
const pathOf = <T>(found: Result<T>): string | undefined =>
  found.ok ? undefined : found.error.issues?.[0]?.path;

const make = async (like: object, answers: readonly HttpResponse[]) => {
  const { http, sent } = mockHttp(answers);
  const input = TaxRateCreate.parse({
    name: 'Import',
    ratePercent: '19',
    ...like,
  });
  return { found: await taxRates.create(callContext(http), input, {}), sent };
};
const change = async (input: object, answers: readonly HttpResponse[]) => {
  const { http, sent } = mockHttp(answers);
  const changes = TaxRateUpdate.parse(input);
  return {
    found: await taxRates.update(callContext(http), id, changes),
    sent,
  };
};

describe('a new tax rate', () => {
  it('for purchases goes where the rate that it follows is reported', async () => {
    const { sent } = await make({ reportedLikeId: 'purchases:24' }, [
      PLACE,
      MADE,
      DOWN,
    ]);
    expect(sent[1]?.url).toContain('/objects/tax/purchasing-tax-detail');
    expect(sent[1]?.body).toEqual({
      kind: 'json',
      value: {
        id: 'Import',
        taxPercent: 19,
        taxUniqueId: 'DE.VAT',
        reverseCharge: true,
        germanTaxDetailKey: 7,
        purchaseGLAccount: { key: '57' },
      },
    });
  });

  it.each([
    ['no rate', {}, [], 'rejected'],
    [
      'a rate that cannot be one',
      { reportedLikeId: 'sales:x' },
      [],
      'rejected',
    ],
    ['a rate that is gone', { reportedLikeId: 'sales:24' }, [NONE], 'rejected'],
    [
      'a rate that cannot be read',
      { reportedLikeId: 'sales:24' },
      [DOWN],
      'unavailable',
    ],
  ])('that follows %s is not made', async (_name, like, answers, code) => {
    const { found, sent } = await make(like, answers);
    expect(codeOf(found)).toBe(code);
    expect(pathOf(found)).toBe(
      code === 'rejected' ? 'reportedLikeId' : undefined,
    );
    expect(sent).toHaveLength(answers.length);
  });
});

describe('a change of a tax rate', () => {
  it('sends only what changes', async () => {
    const { sent } = await change({ status: 'active' }, [MADE, DOWN]);
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: { status: 'active' },
    });
  });

  it('cannot follow a rate of the other side', async () => {
    const { found, sent } = await change({ reportedLikeId: 'sales:24' }, []);
    expect([codeOf(found), pathOf(found)]).toEqual([
      'rejected',
      'reportedLikeId',
    ]);
    expect(sent).toEqual([]);
  });
});
