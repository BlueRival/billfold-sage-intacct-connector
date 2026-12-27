// Reads, creates, changes and deletes items. Written from the OpenAPI definition of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Inventory control, Items, read
// 2026-12-27). An item has one of six types. The two that are counted in stock are inventory. The API
// does not tell a product from a service, so every other one is non_inventory. An item that is only
// bought has no sales side, and one that is only sold has no purchase side. The accounts of an item
// come from its GL group, which holds account numbers, so accountId is left out.
//
// A new item is not counted in stock, since one that is needs a warehouse and a cost method. The id is
// the code, and is not changed. A change of a side that the item does not have is refused.

import { Item as UnifiedItem } from '@billfold/server';
import type { ItemUpdate } from '@billfold/server';
import { createError, err } from '@billfold/server/connector';
import type { HandlerOf } from '@billfold/server/connector';
import { z } from 'zod';
import { STATUSES, given, group } from './map/body';
import type { Body } from './map/body';
import { Meta, metaOf, present, statusOf } from './map/common';
import type { Mapped } from './map/common';
import { activeOnly, each, getOf, readsOf } from './reads';
import type { Target } from './reads';
import { changeOne, createOne, deleteOf } from './writes';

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

const ITEMS: Target<Item, UnifiedItem> = {
  source: {
    object: 'inventory-control/item',
    type: 'item',
    fields: Object.keys(Item.shape),
    schema: Item,
  },
  filtersOf: activeOnly,
  complete: each(itemFrom),
};

const get = getOf(ITEMS);

const bodyOf = ({
  name,
  description,
  sales,
  purchase,
  status,
}: ItemUpdate): Body =>
  given({
    name,
    extendedDescription: description,
    sales: group({ basePrice: sales?.unitPrice }),
    soDescription: sales?.description,
    purchasing: group({ standardCost: purchase?.unitPrice }),
    poDescription: purchase?.description,
    status: status === undefined ? undefined : STATUSES[status],
  });

/** The sides that a change gives and the item does not have. */
const absentSides = (
  changes: ItemUpdate,
  item: UnifiedItem,
): readonly ('sales' | 'purchase')[] =>
  (['sales', 'purchase'] as const).filter(
    side => changes[side] !== undefined && item[side] === undefined,
  );

export const items = {
  ...readsOf(ITEMS),
  create: async (ctx, input, options) =>
    await createOne(ctx, ITEMS.source, {
      body: given({
        id: input.code,
        itemType: 'nonInventory',
        ...bodyOf(input),
      }),
      get,
      options,
    }),
  update: async (ctx, key, changes) => {
    const item = await get(ctx, key);
    if (!item.ok) {
      return item;
    }
    const absent = absentSides(changes, item.value);
    return absent.length === 0
      ? await changeOne(ctx, ITEMS.source, { key, body: bodyOf(changes), get })
      : err(
          createError('unsupported', {
            issues: absent.map(path => ({
              path,
              message: 'The item does not have this side.',
            })),
          }),
        );
  },
  delete: deleteOf(ITEMS),
} satisfies HandlerOf<'item'>;
