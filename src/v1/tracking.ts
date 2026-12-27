// Reads the dimensions department, location, class and project as tracking. Written from the OpenAPI
// definitions of https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Company
// configuration, Dimensions, Departments, Locations and Classes; Projects, Projects; read 2026-12-27).
// A service lists the dimensions of the company, with the name that the company gives each. The records
// of a dimension are its options, and the id of an option names its category: `department:<key>`.
// Dimensions that a company adds itself are not read.

import { RemoteId, TrackingOption } from '@billfold/server';
import type { ListQuery, Page, TrackingCategory } from '@billfold/server';
import { createError, err, ok } from '@billfold/server/connector';
import type { CallContext, Result } from '@billfold/server/connector';
import { z } from 'zod';
import { Meta, metaOf, present, statusOf } from './map/common';
import type { Mapped } from './map/common';
import { activeOnly, each, namedReads } from './reads';
import type { Target } from './reads';
import { serviceRead } from './request';

type Kind = Exclude<TrackingCategory['kind'], 'custom'>;

const DIMENSIONS = [
  ['department', 'company-config/department'],
  ['location', 'company-config/location'],
  ['class', 'company-config/class'],
  ['project', 'projects/project'],
] as const satisfies readonly (readonly [Kind, string])[];

const Dimensions = z
  .object({
    'ia::result': z
      .array(
        z
          .object({
            termName: z.string(),
            isEnabledInGL: z.boolean(),
            dimensionEndpoint: z.string(),
          })
          .readonly(),
      )
      .readonly(),
  })
  .readonly();
type Dimensions = z.infer<typeof Dimensions>;

/** The categories in the order of DIMENSIONS. One that the ledger does not use is archived. */
const categoriesFrom = ({
  'ia::result': dimensions,
}: Dimensions): readonly TrackingCategory[] =>
  DIMENSIONS.flatMap(([kind, object]) =>
    dimensions
      .filter(one => one.dimensionEndpoint === `/objects/${object}`)
      .map(one => ({
        id: RemoteId.parse(kind),
        status: one.isEnabledInGL ? ('active' as const) : ('archived' as const),
        name: one.termName === '' ? kind : one.termName,
        kind,
      })),
  );

async function categories(
  { http }: CallContext,
  operation: string,
): Promise<Result<readonly TrackingCategory[]>> {
  const found = await http.json(
    serviceRead('company-config/dimensions/list', operation),
    Dimensions,
  );
  return found.ok ? ok(categoriesFrom(found.value.value)) : found;
}

export const trackingCategories = {
  list: async (
    ctx: CallContext,
    { includeArchived }: ListQuery,
  ): Promise<Result<Page<TrackingCategory>>> => {
    const found = await categories(ctx, 'tracking_category.list');
    return found.ok
      ? ok({
          items: found.value.filter(
            ({ status }) => includeArchived === true || status === 'active',
          ),
        })
      : found;
  },
  get: async (
    ctx: CallContext,
    id: string,
  ): Promise<Result<TrackingCategory>> => {
    const found = await categories(ctx, 'tracking_category.get');
    if (!found.ok) {
      return found;
    }
    const category = found.value.find(one => one.id === id);
    return category === undefined
      ? err(createError('not_found'))
      : ok(category);
  },
};

const Dimension = z.object({
  ...Meta,
  id: z.string(),
  name: z.string(),
  status: z.string().nullish(),
  'parent.key': z.string().nullish(),
});
type Dimension = z.infer<typeof Dimension>;

const optionFrom =
  (kind: Kind) =>
  (option: Dimension): Mapped<TrackingOption> => {
    const parent = option['parent.key'] ?? '';
    return TrackingOption.safeParse(
      present({
        ...metaOf(option),
        id: `${kind}:${option.key}`,
        status: statusOf(option.status),
        categoryId: kind,
        name: option.name,
        parentId: parent === '' ? undefined : `${kind}:${parent}`,
      }),
    ).data;
  };

const targetOf = (
  kind: Kind,
  object: string,
): Target<Dimension, TrackingOption> => ({
  source: {
    object,
    type: 'tracking_option',
    fields: Object.keys(Dimension.shape),
    schema: Dimension,
  },
  filtersOf: activeOnly,
  complete: each(optionFrom(kind)),
});

export const trackingOptions = namedReads(
  DIMENSIONS.map(([kind, object]) => [kind, targetOf(kind, object)]),
);
