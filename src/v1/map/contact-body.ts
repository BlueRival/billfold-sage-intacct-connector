// The body of a write of a customer or a vendor. Written from the same pages as contact.ts.
// - The names, phone number and address go into the contact `default`, which is made and changed with
//   the customer or vendor that it belongs to.
// - `country` is deprecated, and isoCountryCode wins over it, so only the code is written.
// - The addresses that are sent replace those there, so every part that is left out is cleared. Only the
//   one billing address of the default contact can be written.
// - A phone number that is missing is read from the next field, and the tax id of a vendor from its
//   person, so clearing one clears each of them.

import type { BillfoldError, Contact, ContactUpdate } from '@billfold/server';
import type { Placed } from './contact';
import { STATUSES, given, group } from './body';
import type { Body } from './body';

type Address = Contact['addresses'][number];
type Issues = NonNullable<BillfoldError['issues']>;
type Role = 'customer' | 'vendor';

const NO_ADDRESS = {
  line1: '',
  line2: '',
  line3: '',
  city: '',
  region: '',
  postalCode: '',
  countryCode: '',
} as const;

function addressTo(address: Partial<Address> = {}): Body {
  const all = { ...NO_ADDRESS, ...address };
  return given({
    addressLine1: all.line1,
    addressLine2: all.line2,
    addressLine3: all.line3,
    city: all.city,
    state: all.region,
    postCode: all.postalCode,
    isoCountryCode: all.countryCode,
  });
}

/** Why the addresses of a change cannot be written to the contact as it is. */
export const addressIssues = (
  { addresses }: ContactUpdate,
  { contact, isBilledApart }: Placed,
): Issues =>
  addresses !== undefined &&
  (isBilledApart || contact.addresses.some(({ kind }) => kind !== 'billing'))
    ? [
        {
          path: 'addresses',
          message: 'The contact has addresses that cannot be changed here.',
        },
      ]
    : [];

/** The person of a customer or vendor. `printAs` is the name on documents. */
const personTo = (role: Role, fields: ContactUpdate): Body | undefined =>
  group({
    printAs: fields.name,
    companyName: fields.companyName,
    firstName: fields.firstName,
    lastName: fields.lastName,
    email1: fields.email,
    phone1: fields.phone,
    ...(fields.phone === '' ? { phone2: '', mobile: '' } : {}),
    URL1: fields.website,
    tax:
      role === 'customer' || fields.taxNumber === ''
        ? group({ taxId: fields.taxNumber })
        : undefined,
    mailingAddress:
      fields.addresses === undefined
        ? undefined
        : addressTo(fields.addresses[0]),
  });

export function contactTo(role: Role, fields: ContactUpdate): Body {
  const person = personTo(role, fields);
  return given({
    name: fields.name,
    status: fields.status === undefined ? undefined : STATUSES[fields.status],
    currency: fields.currency,
    taxId: role === 'vendor' ? fields.taxNumber : undefined,
    contacts: person === undefined ? undefined : { default: person },
  });
}
