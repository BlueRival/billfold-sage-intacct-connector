import {
  AccountCreate,
  ContactCreate,
  ContactUpdate,
  ItemCreate,
  RemoteId,
} from '@billfold/server';
import type { HttpResponse } from '@billfold/server/connector';
import { describe, expect, it } from 'vitest';
import { accounts } from '../../src/v1/account';
import { contacts } from '../../src/v1/contact';
import { items } from '../../src/v1/item';
import { callContext, mockHttp, pageOf, reply } from '../mock';

const DOWN = reply({}, 503);
const made = (key: string) => reply({ 'ia::result': { key, id: key } }, 201);

const account = (changes: object = {}) => ({
  key: '9',
  id: '4000',
  name: 'Bread sales',
  status: 'active',
  accountType: 'incomeStatement',
  normalBalance: 'credit',
  closingType: 'closingAccount',
  ...changes,
});
const item = (changes: object = {}) => ({
  key: '7',
  id: 'BREAD',
  name: 'Bread',
  status: 'active',
  itemType: 'nonInventory',
  ...changes,
});
const customer = (changes: object = {}) => ({
  key: '24',
  id: 'C-1',
  name: 'Harbor Cafe',
  status: 'active',
  ...changes,
});
const person = (key: string) => ({
  key,
  'mailingAddress.city': `City ${key}`,
});

const bodies = (sent: ReturnType<typeof mockHttp>['sent']) =>
  sent.map(({ method, url, body }) => [
    method,
    url.replace('https://api.intacct.com/ia/api/v1/', ''),
    body?.kind === 'json' ? body.value : undefined,
  ]);

const id = (text: string) => RemoteId.parse(text);

const createAccount = async (
  type: string,
  answers: readonly HttpResponse[],
) => {
  const { http, sent } = mockHttp(answers);
  const input = AccountCreate.parse({
    code: '4000',
    name: 'Bread sales',
    type,
  });
  return { found: await accounts.create(callContext(http), input, {}), sent };
};

describe('a new account', () => {
  it('of the income statement closes into the one account for it', async () => {
    const { found, sent } = await createAccount('income', [
      pageOf([{ key: '3' }]),
      made('9'),
      pageOf([account()]),
    ]);
    expect(found.ok && found.value).toMatchObject({ id: '9', type: 'income' });
    expect(bodies(sent)[1]).toEqual([
      'POST',
      'objects/general-ledger/account',
      {
        id: '4000',
        name: 'Bread sales',
        accountType: 'incomeStatement',
        normalBalance: 'credit',
        closingType: 'closingAccount',
        closeToGLAccount: { key: '3' },
      },
    ]);
    expect(sent[1]?.retrySafe).toBe(false);
  });

  it.each([
    ['no account to close into', 'income', [pageOf([])], 'unsupported'],
    [
      'two accounts to close into',
      'expense',
      [pageOf([{ key: '3' }, { key: '4' }])],
      'unsupported',
    ],
    ['a type that is not read back', 'equity', [], 'unsupported'],
    ['an answer to the search', 'income', [DOWN], 'unavailable'],
    ['an answer to the create', 'current_asset', [DOWN], 'unavailable'],
  ])('fails with %s', async (_name, type, answers, code) => {
    const { found } = await createAccount(type, answers);
    expect(found.ok ? '' : found.error.code).toBe(code);
  });
});

describe('a change of an account', () => {
  it('of nothing only reads it', async () => {
    const { http, sent } = mockHttp([pageOf([account()])]);
    const found = await accounts.update(callContext(http), id('9'), {});
    expect(found.ok).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it('sends what changes, and reads the account', async () => {
    const { http, sent } = mockHttp([
      made('9'),
      pageOf([account({ status: 'inactive' })]),
    ]);
    const found = await accounts.update(callContext(http), id('9'), {
      status: 'archived',
    });
    expect(found.ok && found.value.status).toBe('archived');
    expect(bodies(sent)[0]).toEqual([
      'PATCH',
      'objects/general-ledger/account/9',
      { status: 'inactive' },
    ]);
  });

  it.each([
    ['x', [], 'not_found'],
    ['9', [DOWN], 'unavailable'],
  ])('of %s can fail', async (key, answers, code) => {
    const { http } = mockHttp(answers);
    const found = await accounts.update(callContext(http), id(key), {
      name: 'Bread',
    });
    expect(found.ok ? '' : found.error.code).toBe(code);
  });
});

describe('a delete', () => {
  it.each([
    ['9', [reply('', 204)], ''],
    ['x', [], 'not_found'],
    ['9', [DOWN], 'unavailable'],
  ])('of %s', async (key, answers, code) => {
    const { http } = mockHttp(answers);
    const found = await accounts.delete(callContext(http), id(key));
    expect(found.ok ? '' : found.error.code).toBe(code);
  });
});

describe('a write of an item', () => {
  it('sends the key of the caller, and can then be sent again', async () => {
    const { http, sent } = mockHttp([made('7'), pageOf([item()])]);
    const input = ItemCreate.parse({
      code: 'BREAD',
      name: 'Bread',
      type: 'non_inventory',
    });
    await items.create(callContext(http), input, { key: 'k-1' });
    expect(sent[0]).toMatchObject({
      headers: { 'idempotency-key': 'k-1' },
      retrySafe: true,
    });
  });

  it('makes an item that is not counted', async () => {
    const { http, sent } = mockHttp([made('7'), pageOf([item()])]);
    const input = ItemCreate.parse({
      code: 'BREAD',
      name: 'Bread',
      type: 'non_inventory',
      sales: { unitPrice: '2.50', description: 'A loaf' },
      purchase: { description: 'Flour' },
    });
    const found = await items.create(callContext(http), input, {});
    expect(found.ok).toBe(true);
    expect(bodies(sent)[0]?.[2]).toEqual({
      id: 'BREAD',
      name: 'Bread',
      itemType: 'nonInventory',
      sales: { basePrice: '2.50' },
      soDescription: 'A loaf',
      poDescription: 'Flour',
    });
  });

  it('clears a text and archives', async () => {
    const { http, sent } = mockHttp([
      pageOf([item()]),
      made('7'),
      pageOf([item()]),
    ]);
    await items.update(callContext(http), id('7'), {
      description: '',
      status: 'archived',
    });
    expect(bodies(sent)[1]?.[2]).toEqual({
      extendedDescription: null,
      status: 'inactive',
    });
  });

  it.each([
    [
      'a side it does not have',
      [pageOf([item({ itemType: 'salesOnlyNonInventory' })])],
      'unsupported',
    ],
    ['no such item', [pageOf([])], 'not_found'],
  ])('refuses a change with %s', async (_name, answers, code) => {
    const { http } = mockHttp(answers);
    const found = await items.update(callContext(http), id('7'), {
      purchase: { description: 'Flour' },
    });
    expect(found.ok ? '' : found.error.code).toBe(code);
  });
});

const updateContact = async (
  key: string,
  changes: object,
  answers: readonly HttpResponse[],
) => {
  const { http, sent } = mockHttp(answers);
  const found = await contacts.update(
    callContext(http),
    id(key),
    ContactUpdate.parse(changes),
  );
  return { found, sent };
};

describe('a write of a contact', () => {
  const FIELDS = {
    name: 'Harbor Cafe',
    accountNumber: 'C-1',
    taxNumber: 'GB1',
    email: 'ada@harbor.test',
    addresses: [{ kind: 'billing', city: 'Bristol', countryCode: 'GB' }],
  };
  const ADDRESS = {
    addressLine1: null,
    addressLine2: null,
    addressLine3: null,
    city: 'Bristol',
    state: null,
    postCode: null,
    isoCountryCode: 'GB',
  };

  it.each([
    ['customer', 'accounts-receivable/customer', {}, { tax: { taxId: 'GB1' } }],
    ['vendor', 'accounts-payable/vendor', { taxId: 'GB1' }, {}],
  ])('makes a %s', async (role, path, top, inner) => {
    const { http, sent } = mockHttp([made('24'), pageOf([customer()])]);
    const input = ContactCreate.parse({
      ...FIELDS,
      isCustomer: role === 'customer',
      isVendor: role === 'vendor',
    });
    const found = await contacts.create(callContext(http), input, {});
    expect(found.ok && found.value.id).toBe(`${role}:24`);
    expect(bodies(sent)[0]).toEqual([
      'POST',
      `objects/${path}`,
      {
        id: 'C-1',
        name: 'Harbor Cafe',
        ...top,
        contacts: {
          default: {
            printAs: 'Harbor Cafe',
            email1: 'ada@harbor.test',
            ...inner,
            mailingAddress: ADDRESS,
          },
        },
      },
    ]);
  });

  it('sends no person when nothing of it changes', async () => {
    const { sent } = await updateContact(
      'customer:24',
      { status: 'archived' },
      [pageOf([customer()]), made('24'), pageOf([customer()])],
    );
    expect(bodies(sent)[1]?.[2]).toEqual({ status: 'inactive' });
  });

  const NO_PHONE = { phone1: null, phone2: null, mobile: null };
  it.each([
    ['customer:24', { phone: '' }, {}, NO_PHONE],
    ['customer:24', { taxNumber: '' }, {}, { tax: { taxId: null } }],
    ['vendor:24', { taxNumber: '' }, { taxId: null }, { tax: { taxId: null } }],
  ])(
    'of %s with %o clears all that is read',
    async (key, changes, top, inner) => {
      const { sent } = await updateContact(key, changes, [
        pageOf([customer()]),
        made('24'),
        pageOf([customer()]),
      ]);
      expect(bodies(sent)[1]?.[2]).toEqual({
        ...top,
        contacts: { default: inner },
      });
    },
  );

  it('clears the address that is left out', async () => {
    const { sent } = await updateContact('vendor:24', { addresses: [] }, [
      pageOf([customer({ 'contacts.default.key': '1' })]),
      pageOf([person('1')]),
      made('24'),
      pageOf([customer()]),
    ]);
    expect(bodies(sent)[2]?.[2]).toEqual({
      contacts: {
        default: {
          mailingAddress: { ...ADDRESS, city: null, isoCountryCode: null },
        },
      },
    });
  });

  it.each([
    [
      'customer:24',
      [
        pageOf([
          customer({
            'contacts.default.key': '1',
            'contacts.shipTo.key': '2',
          }),
        ]),
        pageOf([person('1'), person('2')]),
      ],
      'unsupported',
    ],
    [
      'customer:24',
      [
        pageOf([
          customer({
            'contacts.default.key': '1',
            'contacts.billTo.key': '2',
          }),
        ]),
        pageOf([{ key: '1' }, person('2')]),
      ],
      'unsupported',
    ],
    [
      'customer:24',
      [pageOf([customer({ currency: 'pounds' })])],
      'response_invalid',
    ],
    ['customer:24', [pageOf([])], 'not_found'],
    ['24', [], 'not_found'],
  ])('refuses new addresses of %s', async (key, answers, code) => {
    const { found } = await updateContact(key, { addresses: [] }, answers);
    expect(found.ok ? '' : found.error.code).toBe(code);
  });

  it('deletes by role', async () => {
    const { http, sent } = mockHttp([reply('', 204)]);
    const gone = await contacts.delete(callContext(http), id('vendor:51'));
    expect(gone.ok).toBe(true);
    expect(sent[0]?.url).toMatch(/accounts-payable\/vendor\/51$/);
  });
});
