// The adapter for version 1 of Sage Intacct's REST API.
// Limits, from https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api/api-essentials/txn-volume-concurrency-scaling
// (read 2026-12-27): the lowest tier lets one application have 6 calls open at a time in a company. The
// connector uses 4, so other work of the same application gets through.

import { AdapterId } from '@billfold/server/connector';
import type { Adapter } from '@billfold/server/connector';
import { accounts } from './account';
import { ACCOUNT, CONTACT, ITEM } from './capabilities';
import { classify } from './classify';
import { company } from './company';
import { contacts } from './contact';
import { items } from './item';

const CAPABILITIES: Adapter['capabilities'] = {
  // A customer and a vendor are two records.
  contactRoles: 'separate',
  currencies: 'any',
  objects: { account: ACCOUNT, contact: CONTACT, item: ITEM },
  reports: {},
};

const LIMITS: Adapter['limits'] = [
  { kind: 'concurrency', scope: 'tenant', limit: 4 },
];

export const adapterOf = (): Adapter => ({
  id: AdapterId.parse('v1'),
  capabilities: CAPABILITIES,
  limits: LIMITS,
  classify,
  company,
  objects: { account: accounts, contact: contacts, item: items },
});
