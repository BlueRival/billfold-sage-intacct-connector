import { RemoteId } from '@billfold/server';
import { describe, expect, it } from 'vitest';
import { taxRates } from '../../src/v1/tax';
import { callContext, mockHttp, pageOf } from '../mock';

const detail = (changes: object = {}) => ({
  key: '20',
  id: 'G1 Goods and Services Tax',
  status: 'active',
  taxPercent: 10,
  ...changes,
});

describe('a tax rate', () => {
  it.each([
    ['sales', 'tax/order-entry-tax-detail'],
    ['purchases', 'tax/purchasing-tax-detail'],
  ])('for %s is a %s', async (side, object) => {
    const { http, sent } = mockHttp([pageOf([detail()])]);
    const id = `${side}:20`;
    const found = await taxRates.get(callContext(http), RemoteId.parse(id));
    expect(found.ok && found.value).toEqual({
      id,
      status: 'active',
      name: 'G1 Goods and Services Tax',
      ratePercent: '10',
      appliesTo: [side],
    });
    expect(sent[0]?.body).toMatchObject({ value: { object } });
  });

  it('keeps the digits of a percent that comes as text', async () => {
    const { http } = mockHttp([pageOf([detail({ taxPercent: '8.250' })])]);
    const found = await taxRates.list(callContext(http), {});
    expect(found.ok && found.value.items[0]?.ratePercent).toBe('8.250');
  });
});
