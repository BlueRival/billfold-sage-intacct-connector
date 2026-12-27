// Signs in to a Sage Intacct test account once, and writes the credentials file of the live tests.
// It prints the companies of the sign-in with their ids. CONTRIBUTING.md lists the variables.
//
//   npm run sign-in

import { signInLive } from '@billfold/server/testkit';
import { z } from 'zod';
import { sageIntacct } from '../dist/index.mjs';

const env = z
  .object({
    SAGE_INTACCT_CLIENT_ID: z.string().min(1),
    SAGE_INTACCT_CLIENT_SECRET: z.string().min(1),
    SAGE_INTACCT_REDIRECT_URI: z.url(),
    SAGE_INTACCT_CREDENTIALS_FILE: z.string().min(1),
  })
  .parse(process.env);

console.log(
  await signInLive({
    connector: sageIntacct,
    options: {
      clientId: env.SAGE_INTACCT_CLIENT_ID,
      clientSecret: env.SAGE_INTACCT_CLIENT_SECRET,
    },
    redirectUri: env.SAGE_INTACCT_REDIRECT_URI,
    credentialsFile: env.SAGE_INTACCT_CREDENTIALS_FILE,
  }),
);
