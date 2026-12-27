// Reads tax details as tax rates. Written from the OpenAPI definitions of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Tax, Order entry tax details and
// Purchasing tax details, read 2026-12-27). The two are separate records with keys of their own, so an
// id names which it is: `sales:<key>` or `purchases:<key>`. `taxPercent` is a percent: 10 is 10 percent.

import { TaxRate } from '@billfold/server';
import { z } from 'zod';
import { Meta, metaOf, present, statusOf } from './map/common';
import type { Mapped } from './map/common';
import { activeOnly, each, namedReads } from './reads';
import type { Target } from './reads';

const TaxDetail = z.object({
  ...Meta,
  id: z.string(),
  status: z.string(),
  // A query may give a number as text, as it does for amounts.
  taxPercent: z.union([z.number(), z.string()]),
});
type TaxDetail = z.infer<typeof TaxDetail>;

type Side = 'sales' | 'purchases';

const rateFrom =
  (side: Side) =>
  (detail: TaxDetail): Mapped<TaxRate> =>
    TaxRate.safeParse(
      present({
        ...metaOf(detail),
        id: `${side}:${detail.key}`,
        status: statusOf(detail.status),
        name: detail.id,
        ratePercent: String(detail.taxPercent),
        appliesTo: [side],
      }),
    ).data;

const targetOf = (side: Side, object: string): Target<TaxDetail, TaxRate> => ({
  source: {
    object,
    type: 'tax_rate',
    fields: Object.keys(TaxDetail.shape),
    schema: TaxDetail,
  },
  filtersOf: activeOnly,
  complete: each(rateFrom(side)),
});

export const taxRates = namedReads([
  ['sales', targetOf('sales', 'tax/order-entry-tax-detail')],
  ['purchases', targetOf('purchases', 'tax/purchasing-tax-detail')],
]);
