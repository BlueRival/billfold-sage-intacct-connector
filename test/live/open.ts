// Opens a Sage Intacct test account for the live tests. The variables it needs are listed in
// CONTRIBUTING.md.

import type { Connection } from '@billfold/server';
import { openLive } from '@billfold/server/testkit';
import { z } from 'zod';
import { sageIntacct } from '../../src/index';

export const Env = z.object({
  SAGE_INTACCT_CLIENT_ID: z.string().min(1),
  SAGE_INTACCT_CLIENT_SECRET: z.string().min(1),
  // Live tests may write records, so they run against a test account only.
  SAGE_INTACCT_TENANT_ID: z.string().min(1),
  // The file that `npm run sign-in` wrote. Each refresh writes it again.
  SAGE_INTACCT_CREDENTIALS_FILE: z.string().min(1),
  // Optional: a file to add each request and its answer to.
  SAGE_INTACCT_RECORD_TO: z.string().min(1).optional(),
});

// The addresses of the token and revoke calls in src/auth.ts. Both carry tokens.
const signInUrls = ['https://api.intacct.com/ia/api/v1/oauth2/'];

export async function open(env: z.infer<typeof Env>): Promise<Connection> {
  const path = env.SAGE_INTACCT_RECORD_TO;
  return await openLive({
    connector: sageIntacct,
    options: {
      clientId: env.SAGE_INTACCT_CLIENT_ID,
      clientSecret: env.SAGE_INTACCT_CLIENT_SECRET,
    },
    companyId: env.SAGE_INTACCT_TENANT_ID,
    credentialsFile: env.SAGE_INTACCT_CREDENTIALS_FILE,
    record: path === undefined ? undefined : { path, signInUrls },
  });
}
