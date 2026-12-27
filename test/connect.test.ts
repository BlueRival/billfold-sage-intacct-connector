// The connector and core together, as a host uses them: a sign-in, then two reads
// through the handle. Everything else about the connector is tested on its own.

import { connect, finishSignIn, startSignIn } from '@billfold/server';
import { FakeClock, mockFetch } from '@billfold/server/testkit';
import type { Answer, SentRequest } from '@billfold/server/testkit';
import { expect, it } from 'vitest';
import { sageIntacct } from '../src';
import { SETTINGS, START } from './mock';

const API = 'https://api.intacct.com/ia/api/v1';

// Each answer has the form that the manual shows, with invented values.
const ANSWERS: Readonly<Record<string, Answer>> = {
  [`POST ${API}/oauth2/token`]: {
    body: {
      token_type: 'Bearer',
      access_token: 'access-1',
      refresh_token: 'refresh-1',
      expires_in: 43_200,
    },
  },
  [`POST ${API}/oauth2/introspect`]: {
    body: { active: true, cny_id: 'northwind', company: 'Northwind Bakery' },
  },
  [`GET ${API}/objects/company-config/company-preference/setup`]: {
    body: {
      'ia::result': {
        name: 'Northwind Bakery',
        accounting: { baseCurrency: 'USD', firstFiscalMonth: 'january' },
      },
    },
  },
  [`POST ${API}/services/core/query`]: {
    body: {
      'ia::result': [
        {
          key: '11',
          id: '1000',
          name: 'Checking',
          status: 'active',
          accountType: 'balanceSheet',
          normalBalance: 'debit',
          closingType: 'nonClosingAccount',
        },
      ],
      'ia::meta': { totalCount: 1, start: 1, pageSize: 100, next: null },
    },
  },
};

const answer = ({ method, url }: SentRequest): Answer =>
  ANSWERS[`${method} ${url.split('?')[0] ?? ''}`] ?? { status: 404 };

it('signs in, then reads through the handle', async () => {
  const { fetch, sent } = mockFetch(answer);
  const shared = {
    connector: sageIntacct,
    options: SETTINGS,
    clock: new FakeClock(START),
    fetch,
  };
  const started = await startSignIn({
    ...shared,
    access: 'read_write',
    redirectUri: 'https://app.test/callback',
    state: 'state-1',
  });
  if (!started.ok) {
    throw new Error(started.error.code);
  }
  const finished = await finishSignIn({
    ...shared,
    session: started.value.session,
    callbackParams: { code: 'code-1', state: 'state-1' },
  });
  if (!finished.ok) {
    throw new Error(finished.error.code);
  }
  const { credentials } = finished.value;
  const books = await connect({
    ...shared,
    credentials,
    companyId: 'northwind',
    updateCredentials: async refresh => await refresh(credentials),
  });
  if (!books.ok) {
    throw new Error(books.error.code);
  }

  const company = await books.value.company.get();
  const accounts = await books.value.accounts.list();
  expect(company.ok && company.value.homeCurrency).toBe('USD');
  expect(accounts.ok && accounts.value.items.map(({ name }) => name)).toEqual([
    'Checking',
  ]);
  expect(sent.at(-1)?.headers).toMatchObject({
    authorization: 'Bearer access-1',
  });
});
