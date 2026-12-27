// Reads items. Written from the OpenAPI definition of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Inventory control, Items, read
// 2026-12-27). An item has one of six types. The two that are counted in stock are inventory. The API
// does not tell a product from a service, so every other one is non_inventory. An item that is only
// bought has no sales side, and one that is only sold has no purchase side. The accounts of an item
// come from its GL group, which holds account numbers, so accountId is left out.

import { Item as UnifiedItem } from '@billfold/server';
import { z } from 'zod';
import { Meta, metaOf, present, statusOf } from './map/common';
import type { Mapped } from './map/common';
import { activeOnly, each, readsOf } from './reads';

const Text = z.string().nullish();

const Item = z.object({
  ...Meta,
  id: z.string(),
  name: z.string(),
  status: z.string(),
  itemType: z.enum([
    'inventory',
    'nonInventory',
    'purchaseOnlyNonInventory',
    'salesOnlyNonInventory',
    'kit',
    'stockableKit',
  ]),
  extendedDescription: Text,
  poDescription: Text,
  soDescription: Text,
  quantityOnHand: Text,
  'sales.basePrice': Text,
  'purchasing.standardCost': Text,
});
type Item = z.infer<typeof Item>;

const COUNTED: readonly Item['itemType'][] = ['inventory', 'stockableKit'];

function itemFrom(item: Item): Mapped<UnifiedItem> {
  const isCounted = COUNTED.includes(item.itemType);
  return UnifiedItem.safeParse(
    present({
      ...metaOf(item),
      status: statusOf(item.status),
      code: item.id,
      name: item.name,
      description: item.extendedDescription,
      type: isCounted ? 'inventory' : 'non_inventory',
      sales:
        item.itemType === 'purchaseOnlyNonInventory'
          ? undefined
          : present({
              unitPrice: item['sales.basePrice'],
              description: item.soDescription,
            }),
      purchase:
        item.itemType === 'salesOnlyNonInventory'
          ? undefined
          : present({
              unitPrice: item['purchasing.standardCost'],
              description: item.poDescription,
            }),
      quantityOnHand: isCounted ? item.quantityOnHand : undefined,
    }),
  ).data;
}

export const items = readsOf({
  source: {
    object: 'inventory-control/item',
    type: 'item',
    fields: Object.keys(Item.shape),
    schema: Item,
  },
  filtersOf: activeOnly,
  complete: each(itemFrom),
});
