import { RemoteId } from '@billfold/server';
import type { ListQuery } from '@billfold/server';
import { describe, expect, it } from 'vitest';
import { trackingCategories, trackingOptions } from '../../src/v1/tracking';
import { callContext, mockHttp, pageOf, reply } from '../mock';

const option = (changes: object = {}) => ({
  key: '28',
  id: 'SW',
  name: 'Bakery',
  status: 'active',
  'parent.key': null,
  ...changes,
});

const dimension = (
  endpoint: string,
  termName: string,
  isEnabledInGL = true,
) => ({
  termName,
  isEnabledInGL,
  dimensionEndpoint: `/objects/${endpoint}`,
});
const DIMENSIONS = reply(
  JSON.stringify({
    'ia::result': [
      dimension('projects/project', 'Job', false),
      dimension('accounts-receivable/customer', 'Customer'),
      dimension('company-config/location', ''),
      dimension('company-config/department', 'Team'),
    ],
  }),
);

describe('the tracking categories', () => {
  const list = async (query: ListQuery) =>
    await trackingCategories.list(
      callContext(mockHttp([DIMENSIONS]).http),
      query,
    );

  it('are the dimensions in use, under the names the company gives them', async () => {
    const found = await list({});
    expect(found.ok && found.value.items).toEqual([
      { id: 'department', status: 'active', name: 'Team', kind: 'department' },
      { id: 'location', status: 'active', name: 'location', kind: 'location' },
    ]);
  });

  it('hold one that the ledger does not use only when archived ones are asked for', async () => {
    const found = await list({ includeArchived: true });
    expect(found.ok && found.value.items[2]).toEqual({
      id: 'project',
      status: 'archived',
      name: 'Job',
      kind: 'project',
    });
  });

  it.each([
    ['project', DIMENSIONS, 'Job'],
    ['class', DIMENSIONS, 'not_found'],
    ['class', reply({}, 503), 'unavailable'],
  ])('read by the id %s give what is there', async (id, answer, expected) => {
    const found = await trackingCategories.get(
      callContext(mockHttp([answer]).http),
      id,
    );
    expect(found.ok ? found.value.name : found.error.code).toBe(expected);
  });

  it('fail when they cannot be read', async () => {
    const found = await trackingCategories.list(
      callContext(mockHttp([reply({}, 503)]).http),
      {},
    );
    expect(found.ok ? '' : found.error.code).toBe('unavailable');
  });
});

describe('a tracking option', () => {
  it.each([
    ['department', 'company-config/department'],
    ['location', 'company-config/location'],
    ['class', 'company-config/class'],
    ['project', 'projects/project'],
  ])('of %s names its category and its parent', async (kind, object) => {
    const { http, sent } = mockHttp([pageOf([option({ 'parent.key': '3' })])]);
    const id = `${kind}:28`;
    const found = await trackingOptions.get(
      callContext(http),
      RemoteId.parse(id),
    );
    expect(found.ok && found.value).toEqual({
      id,
      status: 'active',
      categoryId: kind,
      name: 'Bakery',
      parentId: `${kind}:3`,
    });
    expect(sent[0]?.body).toMatchObject({ value: { object } });
  });

  it('at the top has no parent', async () => {
    const { http } = mockHttp([pageOf([option()])]);
    const found = await trackingOptions.list(callContext(http), {});
    expect(found.ok && found.value.items[0]).not.toHaveProperty('parentId');
  });
});
