// Reads, creates, changes and deletes customers and vendors as contacts. Sage Intacct keeps the two apart, so each is one unified
// contact with one role, and its id names the role: `customer:<key>` or `vendor:<key>`. What is
// mapped, and the pages it was written from, are in map/contact.ts. The people of a page of customers
// or vendors are read with one more query, since a query for customers is documented to give only the
// key and the name of the contacts to bill and to ship to. The body of a write is in map/contact-body.ts.
// The id of a customer or vendor is not changed.

import type {
  Contact,
  ContactCreate,
  ContactUpdate,
  CreateOptions,
} from '@billfold/server';
import { createError, err, ok } from '@billfold/server/connector';
import type {
  CallContext,
  HandlerOf,
  Result,
} from '@billfold/server/connector';
import type { z } from 'zod';
import { given } from './map/body';
import type { Mapped } from './map/common';
import {
  Customer,
  Person,
  Vendor,
  contactFrom,
  customerParty,
  personKeys,
  placedFrom,
  vendorParty,
} from './map/contact';
import type { Party, Placed } from './map/contact';
import { addressIssues, contactTo } from './map/contact-body';
import { activeOnly, allOf, getOf, listOf, namedGet, partOf } from './reads';
import type { Get, Source, Target } from './reads';
import { changeOne, createOne, deleteOf } from './writes';

const PEOPLE: Source<Person> = {
  object: 'company-config/contact',
  type: 'contact_person',
  fields: Object.keys(Person.shape),
  schema: Person,
};

type PartyOf<V> = (record: V) => Party;

/** Maps customers or vendors, with the people they name. */
const withPeople =
  <V, R>(
    partyOf: PartyOf<V>,
    map: (party: Party, people: ReadonlyMap<string, Person>) => Mapped<R>,
  ): Target<V, R>['complete'] =>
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
    return ok(parties.map(party => map(party, byKey)));
  };

const CUSTOMERS: Target<z.infer<typeof Customer>, Contact> = {
  source: {
    object: 'accounts-receivable/customer',
    type: 'contact',
    fields: Object.keys(Customer.shape),
    schema: Customer,
  },
  filtersOf: activeOnly,
  complete: withPeople(customerParty, contactFrom),
};

const VENDORS: Target<z.infer<typeof Vendor>, Contact> = {
  source: {
    object: 'accounts-payable/vendor',
    type: 'contact',
    fields: Object.keys(Vendor.shape),
    schema: Vendor,
  },
  filtersOf: activeOnly,
  complete: withPeople(vendorParty, contactFrom),
};

type Role = 'customer' | 'vendor';

const createOf =
  <V>(role: Role, target: Target<V, Contact>) =>
  async (
    ctx: CallContext,
    input: ContactCreate,
    options?: CreateOptions,
  ): Promise<Result<Contact>> =>
    await createOne(ctx, target.source, {
      body: {
        ...given({ id: input.accountNumber }),
        ...contactTo(role, input),
      },
      get: getOf(target),
      options,
    });

const updateOf =
  <V>(role: Role, target: Target<V, Contact>, partyOf: PartyOf<V>) =>
  async (
    ctx: CallContext,
    key: string,
    changes: ContactUpdate,
  ): Promise<Result<Contact>> => {
    const now = await getOf<V, Placed>({
      ...target,
      complete: withPeople(partyOf, placedFrom),
    })(ctx, key);
    if (!now.ok) {
      return now;
    }
    const issues = addressIssues(changes, now.value);
    return issues.length > 0
      ? err(createError('unsupported', { issues }))
      : await changeOne(ctx, target.source, {
          key,
          body: contactTo(role, changes),
          get: getOf(target),
        });
  };

/** What each role does with the records of its object. */
const writesOf = <V>(
  role: Role,
  target: Target<V, Contact>,
  partyOf: PartyOf<V>,
) => ({
  create: createOf(role, target),
  update: updateOf(role, target, partyOf),
  delete: deleteOf(target),
});

const ROLES = {
  customer: writesOf('customer', CUSTOMERS, customerParty),
  vendor: writesOf('vendor', VENDORS, vendorParty),
} as const;

/** The writes for the role that an id names, by its name. */
const byRole = <R>(writes: Readonly<Record<Role, Get<R>>>): Get<R> =>
  namedGet(new Map(Object.entries(writes)));

export const contacts = {
  list: listOf([partOf(CUSTOMERS), partOf(VENDORS)]),
  get: namedGet(
    new Map([
      ['customer', getOf(CUSTOMERS)],
      ['vendor', getOf(VENDORS)],
    ]),
  ),
  create: async (ctx, input, options) =>
    await ROLES[input.isCustomer ? 'customer' : 'vendor'].create(
      ctx,
      input,
      options,
    ),
  update: async (ctx, id, changes) =>
    await byRole({
      customer: async (_ctx, key) =>
        await ROLES.customer.update(ctx, key, changes),
      vendor: async (_ctx, key) => await ROLES.vendor.update(ctx, key, changes),
    })(ctx, id),
  delete: byRole({
    customer: ROLES.customer.delete,
    vendor: ROLES.vendor.delete,
  }),
} satisfies HandlerOf<'contact'>;
