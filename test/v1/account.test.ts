import { Instant, RemoteId } from '@billfold/server';
import type { ListQuery } from '@billfold/server';
import { describe, expect, it } from 'vitest';
import { accounts } from '../../src/v1/account';
import { callContext, mockHttp, pageOf, reply } from '../mock';

const account = (key: string, changes: object = {}) => ({
  key,
  id: `10${key}`,
  name: `Account ${key}`,
  status: 'active',
  accountType: 'balanceSheet',
  normalBalance: 'debit',
  closingType: 'nonClosingAccount',
  alternativeGLAccount: 'none',
  category: null,
  'audit.createdDateTime': '2026-01-02T09:30:00Z',
  'audit.modifiedDateTime': '2026-01-03T10:00:00Z',
  ...changes,
});

const CATEGORIES = pageOf(
  [
    { id: 'Common Stock', accountType: 'equity' },
    { id: 'Cost of Goods', accountType: 'costOfRevenue' },
  ],
  3,
);
const MORE_CATEGORIES = pageOf([{ id: 'Mixed', accountType: 'other' }]);

const listed = async (
  answers: Parameters<typeof mockHttp>[0],
  query: ListQuery = {},
) => {
  const { http, sent } = mockHttp(answers);
  const found = await accounts.list(callContext(http), query);
  return { found, sent };
};

describe('the type of an account', () => {
  it.each([
    [{}, 'current_asset'],
    [{ normalBalance: 'credit' }, 'current_liability'],
    [{ normalBalance: 'credit', closingType: 'closedToAccount' }, 'equity'],
    [{ accountType: 'incomeStatement' }, 'expense'],
    [{ accountType: 'incomeStatement', normalBalance: 'credit' }, 'income'],
    [{ alternativeGLAccount: 'receivablesAccount' }, 'accounts_receivable'],
    [
      { alternativeGLAccount: 'payablesAccount', normalBalance: 'credit' },
      'accounts_payable',
    ],
  ])('of %j without a category is %s', async (changes, type) => {
    const { found } = await listed([pageOf([account('1', changes)])]);
    expect(found.ok && found.value.items.map(one => one.type)).toEqual([type]);
  });

  it('comes from its category, on whatever page of the categories that is', async () => {
    const { found, sent } = await listed([
      pageOf([
        account('1', { category: 'Common Stock', normalBalance: 'credit' }),
        account('2', {
          category: 'Cost of Goods',
          accountType: 'incomeStatement',
        }),
        account('3', { category: 'Mixed', normalBalance: 'credit' }),
        account('4', { category: 'Gone' }),
      ]),
      CATEGORIES,
      MORE_CATEGORIES,
    ]);
    expect(found.ok && found.value.items.map(one => one.type)).toEqual([
      'equity',
      'cost_of_sales',
      'current_liability',
      'current_asset',
    ]);
    expect(sent[2]?.body).toMatchObject({ value: { start: 3 } });
  });
});

describe('a list of accounts', () => {
  it('asks for active records of every entity, changed since a moment, in one order', async () => {
    const { found, sent } = await listed([pageOf([account('1')], 51)], {
      pageSize: 50,
      modifiedSince: Instant.parse('2026-01-01T00:00:00.000Z'),
    });
    expect(found.ok && found.value.items).toEqual([
      {
        id: '1',
        status: 'active',
        code: '101',
        name: 'Account 1',
        type: 'current_asset',
        createdAt: '2026-01-02T09:30:00Z',
        updatedAt: '2026-01-03T10:00:00Z',
      },
    ]);
    expect(sent[0]?.body).toMatchObject({
      value: {
        object: 'general-ledger/account',
        filters: [
          { $eq: { status: 'active' } },
          { $gte: { 'audit.modifiedDateTime': '2026-01-01T00:00:00.000Z' } },
        ],
        filterParameters: { includePrivate: true },
        orderBy: [{ key: 'asc' }],
        start: 1,
        size: 50,
      },
    });
  });

  it('goes on where the page before ended, and can hold archived records', async () => {
    const first = await listed([pageOf([account('1')], 101)]);
    const cursor = first.found.ok ? first.found.value.nextCursor : undefined;
    const { found, sent } = await listed(
      [pageOf([account('2', { status: 'inactive' })])],
      { includeArchived: true, ...(cursor === undefined ? {} : { cursor }) },
    );
    expect(found.ok && found.value).toMatchObject({
      items: [{ id: '2', status: 'archived' }],
    });
    expect(found.ok && found.value.nextCursor).toBeUndefined();
    expect(sent[0]?.body).toMatchObject({ value: { start: 101 } });
    expect(sent[0]?.body).not.toHaveProperty('value.filters');
  });

  it.each([
    ['a cursor that is none', [], { cursor: 'x' }, 'cursor_expired'],
    ['a refused query', [reply({}, 403)], {}, 'permission_denied'],
    [
      'an account without a name',
      [pageOf([account('1', { name: '' })])],
      {},
      'response_invalid',
    ],
    [
      'categories that cannot be read',
      [pageOf([account('1', { category: 'Mixed' })]), reply({}, 503)],
      {},
      'unavailable',
    ],
  ])('fails on %s', async (_what, answers, query, code) => {
    const { found } = await listed(answers, query);
    expect(!found.ok && found.error.code).toBe(code);
  });
});

const read = async (id: string, answers: Parameters<typeof mockHttp>[0]) => {
  const { http, sent } = mockHttp(answers);
  const found = await accounts.get(callContext(http), RemoteId.parse(id));
  return { found, sent };
};

describe('one account', () => {
  it('is asked for by its key, archived or not', async () => {
    const { found, sent } = await read('7', [
      pageOf([account('7', { status: 'inactive' })]),
    ]);
    expect(found.ok && found.value.status).toBe('archived');
    expect(sent[0]?.body).toMatchObject({
      value: { filters: [{ $eq: { key: '7' } }] },
    });
  });

  it.each([
    ['that is not there', '7', [pageOf([])], 'not_found'],
    ['whose id is no key', 'x-1', [], 'not_found'],
    ['that cannot be read', '7', [reply({}, 503)], 'unavailable'],
    [
      'that cannot be mapped',
      '7',
      [pageOf([account('7', { name: '' })])],
      'response_invalid',
    ],
  ])('%s is an error', async (_what, id, answers, code) => {
    const { found } = await read(id, answers);
    expect(!found.ok && found.error.code).toBe(code);
  });
});
