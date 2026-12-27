import { Credentials } from '@billfold/server/connector';
import { describe, expect, it } from 'vitest';
import { authOf, classifyOAuth } from '../src/auth';
import { SETTINGS, authContext, mockAuthHttp, reply } from './mock';

const auth = authOf(SETTINGS);
const REDIRECT = 'https://app.test/callback';

const TOKEN = {
  token_type: 'Bearer',
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  expires_in: 43_200,
};
const COMPANY = {
  active: true,
  cny_id: 'northwind',
  company: 'Northwind Bakery',
  entity_id: '',
};

const CREDENTIALS = Credentials.parse({
  accessToken: 'access-1',
  accessTokenExpiresAt: '2026-01-01T12:00:00.000Z',
  refreshToken: 'refresh-1',
  attributes: {},
});
const { refreshToken: _refreshToken, ...REST } = CREDENTIALS;
const NO_REFRESH = Credentials.parse(REST);

const callback = {
  redirectUri: REDIRECT,
  callbackParams: { code: 'code-1', state: 'state-1' },
};

describe('the sign-in address', () => {
  it('names the app and asks for a refresh token', () => {
    const url = new URL(
      auth.signInUrl({ redirectUri: REDIRECT, state: 's', access: 'read' }),
    );
    expect(url.origin + url.pathname).toBe(
      'https://api.intacct.com/ia/api/v1/oauth2/authorize',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'client-1',
      redirect_uri: REDIRECT,
      state: 's',
      scope: 'offline_access',
    });
  });
});

describe('the exchange of a code', () => {
  it('gives the credentials and the one company of the sign-in', async () => {
    const { http, sent } = mockAuthHttp([reply(TOKEN), reply(COMPANY)]);
    const grant = await auth.exchange(authContext(http), callback);
    expect(grant.ok && grant.value).toEqual({
      credentials: CREDENTIALS,
      tenants: [
        { tenantId: 'northwind', name: 'Northwind Bakery', attributes: {} },
      ],
    });
    expect(sent[0]?.body).toEqual({
      kind: 'form',
      value: {
        grant_type: 'authorization_code',
        code: 'code-1',
        redirect_uri: REDIRECT,
        client_id: 'client-1',
        client_secret: 'secret-1',
      },
    });
    expect(sent[1]).toMatchObject({
      body: { kind: 'form', value: { token: 'access-1' } },
      auth: { kind: 'basic', user: 'client-1', password: 'secret-1' },
    });
  });

  it('works without a refresh token until the access token ends', async () => {
    const { refresh_token: _none, ...noToken } = TOKEN;
    const { http } = mockAuthHttp([reply(noToken), reply(COMPANY)]);
    const grant = await auth.exchange(authContext(http), callback);
    expect(grant.ok && grant.value.credentials).toEqual(NO_REFRESH);
  });

  it('says that the user has to sign in when there is no code, a wrong one, or a dead token', async () => {
    const none = await auth.exchange(authContext(mockAuthHttp([]).http), {
      ...callback,
      callbackParams: { error: 'access_denied' },
    });
    const wrong = await auth.exchange(
      authContext(mockAuthHttp([reply({ error: 'invalid_grant' }, 400)]).http),
      callback,
    );
    const dead = await auth.exchange(
      authContext(mockAuthHttp([reply(TOKEN), reply({ active: false })]).http),
      callback,
    );
    expect(
      [none, wrong, dead].map(one => (one.ok ? '' : one.error.code)),
    ).toEqual(['auth_required', 'auth_required', 'auth_required']);
  });

  it('fails when the company cannot be read', async () => {
    const { http } = mockAuthHttp([reply(TOKEN), reply({}, 503)]);
    const grant = await auth.exchange(authContext(http), callback);
    expect(grant.ok ? '' : grant.error.code).toBe('unavailable');
  });
});

describe('a refresh', () => {
  it('takes the new refresh token, and keeps the old one when none comes', async () => {
    const { refresh_token: _old, ...noToken } = TOKEN;
    const { http, sent } = mockAuthHttp([
      reply({ ...TOKEN, access_token: 'a2', refresh_token: 'r2' }),
      reply(noToken),
    ]);
    const first = await auth.refresh(authContext(http), CREDENTIALS);
    const second = await auth.refresh(authContext(http), CREDENTIALS);
    expect(first.ok && first.value).toEqual({
      ...CREDENTIALS,
      accessToken: 'a2',
      refreshToken: 'r2',
    });
    expect(second.ok && second.value.refreshToken).toBe('refresh-1');
    expect(sent[0]?.body).toMatchObject({
      value: { grant_type: 'refresh_token', refresh_token: 'refresh-1' },
    });
    expect(sent[0]?.retrySafe).toBe(false);
  });

  it('asks for a new sign-in without a refresh token', async () => {
    const { http, sent } = mockAuthHttp([]);
    const fresh = await auth.refresh(authContext(http), NO_REFRESH);
    expect(fresh.ok ? '' : fresh.error.code).toBe('auth_required');
    expect(sent).toEqual([]);
  });
});

describe('a sign-out', () => {
  it.each([
    ['the refresh token', CREDENTIALS, 'refresh-1'],
    ['the access token when it is the only one', NO_REFRESH, 'access-1'],
  ])('revokes %s', async (_what, credentials, token) => {
    const { http, sent } = mockAuthHttp([reply({ revoked: true })]);
    const done = await auth.revoke?.(authContext(http), credentials);
    expect(done?.ok).toBe(true);
    expect(sent[0]?.body).toMatchObject({ value: { token } });
  });

  it('says so when it fails', async () => {
    const { http } = mockAuthHttp([reply({}, 500)]);
    const done = await auth.revoke?.(authContext(http), CREDENTIALS);
    expect(done?.ok).toBe(false);
  });
});

describe('an answer of the sign-in', () => {
  it.each([
    [200, '{}', { kind: 'ok' }],
    [429, '', { kind: 'retry', reason: 'rate_limited' }],
    [500, '', { kind: 'retry', reason: 'unavailable' }],
    [
      401,
      '{"error":"invalid_client"}',
      { kind: 'error', code: 'config_invalid', vendorCode: 'invalid_client' },
    ],
    [
      401,
      'no JSON',
      { kind: 'error', code: 'auth_required', vendorCode: '401' },
    ],
  ])('%d %s', (status, bodyText, meaning) => {
    expect(classifyOAuth({ status, bodyText, headers: {} })).toEqual(meaning);
  });
});
