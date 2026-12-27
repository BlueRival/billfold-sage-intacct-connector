import { describe, expect, it } from 'vitest';
import { items } from '../../src/v1/item';
import { callContext, mockHttp, pageOf } from '../mock';

const item = (changes: object = {}) => ({
  key: '5',
  id: 'FLOUR-25',
  name: 'Flour, 25 kg',
  status: 'active',
  itemType: 'inventory',
  extendedDescription: 'Strong white flour',
  poDescription: 'Flour from the mill',
  soDescription: 'Flour, one bag',
  quantityOnHand: '12',
  'sales.basePrice': '30.00',
  'purchasing.standardCost': '18.50',
  ...changes,
});

const listed = async (changes: object = {}) => {
  const { http } = mockHttp([pageOf([item(changes)])]);
  const found = await items.list(callContext(http), {});
  return found.ok ? found.value.items : found.error.code;
};

describe('an item', () => {
  it('has a side for sales, one for purchases and its stock', async () => {
    await expect(listed()).resolves.toEqual([
      {
        id: '5',
        status: 'active',
        code: 'FLOUR-25',
        name: 'Flour, 25 kg',
        description: 'Strong white flour',
        type: 'inventory',
        sales: { unitPrice: '30.00', description: 'Flour, one bag' },
        purchase: { unitPrice: '18.50', description: 'Flour from the mill' },
        quantityOnHand: '12',
      },
    ]);
  });

  it.each([
    ['nonInventory', 'non_inventory', true, true],
    ['kit', 'non_inventory', true, true],
    ['stockableKit', 'inventory', true, true],
    ['purchaseOnlyNonInventory', 'non_inventory', false, true],
    ['salesOnlyNonInventory', 'non_inventory', true, false],
  ])('of type %s is %s', async (itemType, type, isSold, isBought) => {
    const found = await listed({ itemType });
    expect(found).toMatchObject([{ type }]);
    expect(JSON.stringify(found).includes('"sales"')).toBe(isSold);
    expect(JSON.stringify(found).includes('"purchase"')).toBe(isBought);
  });

  it('of a type that is new is refused', async () => {
    await expect(listed({ itemType: 'bundle' })).resolves.toBe(
      'response_invalid',
    );
  });
});
