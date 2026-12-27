// Reads customers and vendors as contacts. Sage Intacct keeps the two apart, so each is one unified
// contact with one role, and its id names the role: `customer:<key>` or `vendor:<key>`. What is
// mapped, and the pages it was written from, are in map/contact.ts. The people of a page of customers
// or vendors are read with one more query, since a query for customers is documented to give only the
// key and the name of the contacts to bill and to ship to.

import type { Contact } from '@billfold/server';
import { createError, err, ok } from '@billfold/server/connector';
import type { CallContext } from '@billfold/server/connector';
import type { z } from 'zod';
import {
  Customer,
  Person,
  Vendor,
  contactFrom,
  customerParty,
  personKeys,
  vendorParty,
} from './map/contact';
import type { Party } from './map/contact';
import { activeOnly, allOf, getOf, listOf, partOf } from './reads';
import type { Source, Target } from './reads';

const PEOPLE: Source<Person> = {
  object: 'company-config/contact',
  type: 'contact_person',
  fields: Object.keys(Person.shape),
  schema: Person,
};

/** Maps customers or vendors, with the people they name. */
const withPeople =
  <V>(partyOf: (record: V) => Party): Target<V, Contact>['complete'] =>
  async (ctx, records) => {
    const parties = records.map(record => partyOf(record));
    const keys = [...new Set(parties.flatMap(party => personKeys(party)))];
    const people =
      keys.length === 0
        ? ok([])
        : await allOf(ctx, PEOPLE, [{ $in: { key: keys } }]);
    if (!people.ok) {
      return people;
    }
    const byKey = new Map(people.value.map(person => [person.key, person]));
    return ok(parties.map(party => contactFrom(party, byKey)));
  };

const CUSTOMERS: Target<z.infer<typeof Customer>, Contact> = {
  source: {
    object: 'accounts-receivable/customer',
    type: 'contact',
    fields: Object.keys(Customer.shape),
    schema: Customer,
  },
  filtersOf: activeOnly,
  complete: withPeople(customerParty),
};

const VENDORS: Target<z.infer<typeof Vendor>, Contact> = {
  source: {
    object: 'accounts-payable/vendor',
    type: 'contact',
    fields: Object.keys(Vendor.shape),
    schema: Vendor,
  },
  filtersOf: activeOnly,
  complete: withPeople(vendorParty),
};

const GETS = new Map([
  ['customer', getOf(CUSTOMERS)],
  ['vendor', getOf(VENDORS)],
]);

export const contacts = {
  list: listOf([partOf(CUSTOMERS), partOf(VENDORS)]),
  get: async (ctx: CallContext, id: string) => {
    const [role = '', key = '', ...rest] = id.split(':');
    const get = rest.length === 0 ? GETS.get(role) : undefined;
    return get === undefined
      ? err(createError('not_found'))
      : await get(ctx, key);
  },
};
