import { RemoteId } from '@billfold/server';
import type { ListQuery } from '@billfold/server';
import { encodeCursor } from '@billfold/server/connector';
import { describe, expect, it } from 'vitest';
import { contacts } from '../../src/v1/contact';
import { callContext, mockHttp, pageOf, reply } from '../mock';

const person = (key: string, changes: object = {}) => ({
  key,
  firstName: 'Ada',
  lastName: 'Moss',
  companyName: 'Harbor Cafe Ltd',
  email1: 'ada@harbor.test',
  phone1: '',
  phone2: null,
  mobile: '555-0101',
  URL1: 'https://harbor.test',
  'tax.taxId': 'GB123',
  'mailingAddress.addressLine1': `${key} Quay Street`,
  'mailingAddress.city': 'Bristol',
  'mailingAddress.isoCountryCode': 'GB',
  ...changes,
});

const customer = (changes: object = {}) => ({
  key: '24',
  id: 'C-00003',
  name: 'Harbor Cafe',
  status: 'active',
  currency: 'GBP',
  'contacts.default.key': '1',
  'contacts.billTo.key': null,
  'contacts.shipTo.key': null,
  ...changes,
});

const vendor = (changes: object = {}) => ({
  key: '51',
  id: 'V-00014',
  name: 'River Mill',
  status: 'active',
  currency: null,
  taxId: '99-1',
  'contacts.default.key': null,
  'contacts.payTo.key': null,
  ...changes,
});

const list = async (
  answers: Parameters<typeof mockHttp>[0],
  query: ListQuery = {},
) => {
  const { http, sent } = mockHttp(answers);
  const found = await contacts.list(callContext(http), query);
  return { found, sent };
};
const get = async (id: string, answers: Parameters<typeof mockHttp>[0]) => {
  const { http, sent } = mockHttp(answers);
  const found = await contacts.get(callContext(http), RemoteId.parse(id));
  return { found, sent };
};

describe('a customer', () => {
  it('has the names and the address of its default contact', async () => {
    const { found, sent } = await get('customer:24', [
      pageOf([customer()]),
      pageOf([person('1')]),
    ]);
    expect(found.ok && found.value).toEqual({
      id: 'customer:24',
      status: 'active',
      name: 'Harbor Cafe',
      isCustomer: true,
      isVendor: false,
      companyName: 'Harbor Cafe Ltd',
      firstName: 'Ada',
      lastName: 'Moss',
      email: 'ada@harbor.test',
      phone: '555-0101',
      website: 'https://harbor.test',
      taxNumber: 'GB123',
      currency: 'GBP',
      accountNumber: 'C-00003',
      addresses: [
        {
          kind: 'billing',
          line1: '1 Quay Street',
          city: 'Bristol',
          countryCode: 'GB',
        },
      ],
    });
    expect(sent[1]?.body).toMatchObject({
      value: {
        object: 'company-config/contact',
        filters: [{ $in: { key: ['1'] } }],
      },
    });
  });

  it('has the addresses to bill and to ship to beside that of its default contact', async () => {
    const { found } = await get('customer:24', [
      pageOf([
        customer({ 'contacts.billTo.key': '2', 'contacts.shipTo.key': '3' }),
      ]),
      pageOf([person('1'), person('2'), person('3')]),
    ]);
    expect(
      found.ok && found.value.addresses.map(({ kind, line1 }) => [kind, line1]),
    ).toEqual([
      ['billing', '2 Quay Street'],
      ['shipping', '3 Quay Street'],
      ['other', '1 Quay Street'],
    ]);
  });

  it('has one billing address when it is billed at its default contact', async () => {
    const { found } = await get('customer:24', [
      pageOf([customer({ 'contacts.billTo.key': '1' })]),
      pageOf([person('1')]),
    ]);
    expect(found.ok && found.value.addresses).toHaveLength(1);
  });

  it('whose contact has no address has none', async () => {
    const { found } = await get('customer:24', [
      pageOf([customer()]),
      pageOf([{ key: '1' }]),
    ]);
    expect(found.ok && found.value.addresses).toEqual([]);
  });

  it('that takes no new transactions is archived', async () => {
    const { found } = await get('customer:24', [
      pageOf([
        customer({ status: 'activeNonPosting', 'contacts.default.key': null }),
      ]),
    ]);
    expect(found.ok && found.value).toMatchObject({
      status: 'archived',
      addresses: [],
    });
  });
});

describe('a list of contacts', () => {
  it('has the customers, then the vendors', async () => {
    const first = await list([pageOf([customer()]), pageOf([person('1')])]);
    const cursor = first.found.ok ? first.found.value.nextCursor : undefined;
    const second = await list(
      [pageOf([vendor()])],
      cursor === undefined ? {} : { cursor },
    );
    expect(first.found.ok && first.found.value.items).toHaveLength(1);
    expect(second.found.ok && second.found.value).toEqual({
      items: [
        {
          id: 'vendor:51',
          status: 'active',
          name: 'River Mill',
          isCustomer: false,
          isVendor: true,
          taxNumber: '99-1',
          accountNumber: 'V-00014',
          addresses: [],
        },
      ],
    });
  });

  it('fails when the people cannot be read, and on a cursor past its end', async () => {
    const people = await list([pageOf([customer()]), reply({}, 503)]);
    const past = await list([], {
      cursor: encodeCursor({ v: 1, part: 2, start: 1 }),
    });
    expect(
      [people, past].map(({ found }) => (found.ok ? '' : found.error.code)),
    ).toEqual(['unavailable', 'cursor_expired']);
  });
});

describe('an id that names no contact', () => {
  it.each(['24', 'employee:24', 'customer:24:1', 'vendor:x'])(
    '%s is not found, without a call',
    async id => {
      const { found, sent } = await get(id, []);
      expect(found.ok ? '' : found.error.code).toBe('not_found');
      expect(sent).toEqual([]);
    },
  );
});
