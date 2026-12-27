// Sign-in for Sage Intacct: OAuth 2.0 with an authorization code. One sign-in reaches one company,
// at its top level. Written from (read 2026-12-27):
// - https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api/authorization-and-security/oauth2
// The scope offline_access asks for a refresh token. The answer of a refresh has a refresh token too;
// the page does not say whether the old one ends, so the new one is kept and a refresh is never sent
// twice. The page has no scope for reading only: what a user may do is set in the company. The page
// does not show the error of the token address, so it is read as RFC 6749 section 5.2 defines it.

import {
  Credentials,
  Tenant,
  createError,
  err,
  ok,
} from '@billfold/server/connector';
import type {
  AuthContext,
  Classification,
  ConnectorAuth,
  HttpRequest,
  HttpResponse,
  Result,
} from '@billfold/server/connector';
import { z } from 'zod';
import { readJson } from './json';
import type { Settings } from './options';

const OAUTH = 'https://api.intacct.com/ia/api/v1/oauth2';

const Token = z.object({
  access_token: z.string().min(1),
  expires_in: z.int().positive(),
  refresh_token: z.string().min(1).optional(),
});

const Introspection = z.discriminatedUnion('active', [
  z.object({
    active: z.literal(true),
    cny_id: z.string().min(1),
    company: z.string().min(1),
  }),
  z.object({ active: z.literal(false) }),
]);

const OAuthError = z.object({ error: z.string() });

/** What an answer of the token, revoke and introspect addresses means. */
export function classifyOAuth({
  status,
  bodyText,
}: HttpResponse): Classification {
  if (status < 400) {
    return { kind: 'ok' };
  }
  if (status === 429) {
    return { kind: 'retry', reason: 'rate_limited' };
  }
  if (status >= 500) {
    return { kind: 'retry', reason: 'unavailable' };
  }
  const vendorCode = readJson(bodyText, OAuthError)?.error ?? String(status);
  const code =
    vendorCode === 'invalid_client' ? 'config_invalid' : 'auth_required';
  return { kind: 'error', code, vendorCode };
}

const post = (
  path: string,
  value: Readonly<Record<string, string>>,
  rest: Pick<HttpRequest, 'operation' | 'retrySafe' | 'auth'>,
): HttpRequest => ({
  method: 'POST',
  url: `${OAUTH}/${path}`,
  headers: { accept: 'application/json' },
  body: { kind: 'form', value },
  auth: 'none',
  ...rest,
});

async function readToken(
  { http, clock }: AuthContext,
  { clientId, clientSecret }: Settings,
  ask: Readonly<Record<string, string>>,
): Promise<Result<Credentials>> {
  const answer = await http.json(
    post(
      'token',
      { ...ask, client_id: clientId, client_secret: clientSecret },
      { operation: 'sign_in', retrySafe: false },
    ),
    Token,
  );
  if (!answer.ok) {
    return answer;
  }
  const { access_token, expires_in, refresh_token } = answer.value.value;
  const refreshToken = refresh_token ?? ask['refresh_token'];
  return ok(
    Credentials.parse({
      accessToken: access_token,
      accessTokenExpiresAt: new Date(
        clock.now() + expires_in * 1000,
      ).toISOString(),
      ...(refreshToken === undefined ? {} : { refreshToken }),
      attributes: {},
    }),
  );
}

const tenantFrom = (found: z.infer<typeof Introspection>): Result<Tenant> =>
  found.active
    ? ok(
        Tenant.parse({
          tenantId: found.cny_id,
          name: found.company,
          attributes: {},
        }),
      )
    : err(createError('auth_required'));

/** The company of an access token. With the keys of the app, the answer has the company's name. */
async function tenantOf(
  { http }: AuthContext,
  { clientId, clientSecret }: Settings,
  { accessToken }: Credentials,
): Promise<Result<Tenant>> {
  const auth = {
    kind: 'basic',
    user: clientId,
    password: clientSecret,
  } as const;
  const answer = await http.json(
    post(
      'introspect',
      { token: accessToken },
      { operation: 'sign_in', retrySafe: true, auth },
    ),
    Introspection,
  );
  return answer.ok ? tenantFrom(answer.value.value) : answer;
}

/** Trades the code of the callback for credentials, and names the company they reach. */
async function exchanged(
  ctx: AuthContext,
  settings: Settings,
  { redirectUri, callbackParams }: Parameters<ConnectorAuth['exchange']>[1],
): ReturnType<ConnectorAuth['exchange']> {
  const { code } = callbackParams;
  if (code === undefined) {
    // The user said no, or the sign-in did not finish.
    return err(createError('auth_required'));
  }
  const credentials = await readToken(ctx, settings, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
  });
  if (!credentials.ok) {
    return credentials;
  }
  const tenant = await tenantOf(ctx, settings, credentials.value);
  return tenant.ok
    ? ok({ credentials: credentials.value, tenants: [tenant.value] })
    : tenant;
}

async function revoked(
  { http }: AuthContext,
  { clientId, clientSecret }: Settings,
  { accessToken, refreshToken }: Credentials,
): Promise<Result<void>> {
  const answer = await http.text(
    post(
      'revoke',
      {
        client_id: clientId,
        client_secret: clientSecret,
        token: refreshToken ?? accessToken,
      },
      { operation: 'sign_out', retrySafe: true },
    ),
  );
  return answer.ok ? ok(undefined) : answer;
}

/** The sign-in of the connector, with the app's keys. */
export function authOf(settings: Settings): ConnectorAuth {
  return {
    classify: classifyOAuth,
    signInUrl: ({ redirectUri, state }) =>
      `${OAUTH}/authorize?${new URLSearchParams({
        response_type: 'code',
        client_id: settings.clientId,
        redirect_uri: redirectUri,
        state,
        scope: 'offline_access',
      }).toString()}`,
    exchange: async (ctx, callback) => await exchanged(ctx, settings, callback),
    refresh: async (ctx, { refreshToken }) =>
      refreshToken === undefined
        ? err(createError('auth_required'))
        : await readToken(ctx, settings, {
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
          }),
    revoke: async (ctx, credentials) =>
      await revoked(ctx, settings, credentials),
  };
}
