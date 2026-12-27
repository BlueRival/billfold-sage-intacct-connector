// A customer or a vendor, and the people of it, as one unified contact. Written from the OpenAPI
// definitions of https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Accounts
// receivable, Customers; Accounts payable, Vendors; Company configuration, Contacts; read 2026-12-27).
//
// A customer has its name, currency and tax id. The names, phone numbers and address are those of its
// contacts: `default`, which stands for each one that is not set, and one to bill and one to ship to.
// A vendor has one to pay. The address to bill or to pay is the billing address, and the one of the
// default contact is `other` when it is not the same contact.

import { Contact, CountryCode } from '@billfold/server';
import { z } from 'zod';
import { Meta, metaOf, present, statusOf } from './common';
import type { Mapped } from './common';

const Text = z.string().nullish();
type Text = z.infer<typeof Text>;

const ADDRESS = {
  'mailingAddress.addressLine1': Text,
  'mailingAddress.addressLine2': Text,
  'mailingAddress.addressLine3': Text,
  'mailingAddress.city': Text,
  'mailingAddress.state': Text,
  'mailingAddress.postCode': Text,
  'mailingAddress.country': Text,
  'mailingAddress.isoCountryCode': Text,
};

/** A person or a place of a customer or vendor, from the company's list of contacts. */
export const Person = z.object({
  key: z.string(),
  firstName: Text,
  lastName: Text,
  companyName: Text,
  email1: Text,
  phone1: Text,
  phone2: Text,
  mobile: Text,
  URL1: Text,
  'tax.taxId': Text,
  ...ADDRESS,
});
export type Person = z.infer<typeof Person>;

const PARTY = {
  ...Meta,
  id: z.string(),
  name: z.string(),
  status: Text,
  currency: Text,
  'contacts.default.key': Text,
};

export const Customer = z.object({
  ...PARTY,
  'contacts.billTo.key': Text,
  'contacts.shipTo.key': Text,
});
type Customer = z.infer<typeof Customer>;

export const Vendor = z.object({
  ...PARTY,
  taxId: Text,
  'contacts.payTo.key': Text,
});
type Vendor = z.infer<typeof Vendor>;

/** A customer or a vendor in one form, with the keys of its contacts. */
export interface Party {
  readonly role: 'customer' | 'vendor';
  readonly fields: z.infer<typeof PartyFields>;
  readonly taxId: Text;
  readonly main: Text;
  readonly billing: Text;
  readonly shipping: Text;
}
const PartyFields = z.object(PARTY);

export const customerParty = (fields: Customer): Party => ({
  role: 'customer',
  fields,
  taxId: undefined,
  main: fields['contacts.default.key'],
  billing: fields['contacts.billTo.key'],
  shipping: fields['contacts.shipTo.key'],
});

export const vendorParty = (fields: Vendor): Party => ({
  role: 'vendor',
  fields,
  taxId: fields.taxId,
  main: fields['contacts.default.key'],
  billing: fields['contacts.payTo.key'],
  shipping: undefined,
});

/** The keys of the contacts that a customer or vendor names. */
export const personKeys = ({
  main,
  billing,
  shipping,
}: Party): readonly string[] =>
  [main, billing, shipping].flatMap(key =>
    key === undefined || key === null ? [] : [key],
  );

/** The address in a list of its own, or an empty list when no part of it has a value. */
function addressOf(
  kind: 'billing' | 'shipping' | 'other',
  person: Person | undefined,
): readonly object[] {
  if (person === undefined) {
    return [];
  }
  const filled = present({
    line1: person['mailingAddress.addressLine1'],
    line2: person['mailingAddress.addressLine2'],
    line3: person['mailingAddress.addressLine3'],
    city: person['mailingAddress.city'],
    region: person['mailingAddress.state'],
    postalCode: person['mailingAddress.postCode'],
    country: person['mailingAddress.country'],
    countryCode: CountryCode.safeParse(person['mailingAddress.isoCountryCode'])
      .data,
  });
  return Object.keys(filled).length === 0 ? [] : [{ kind, ...filled }];
}

const firstOf = (...texts: readonly Text[]): Text =>
  texts.find(text => typeof text === 'string' && text.trim() !== '');

type People = ReadonlyMap<string, Person>;

/** Whether the address to bill or to pay is the one of another contact than the default one. */
const isApart = ({ main, billing }: Party): boolean =>
  firstOf(billing) !== undefined && billing !== main;

function addressesOf(party: Party, people: People): readonly object[] {
  const { main, billing, shipping } = party;
  const personOf = (key: Text) => people.get(key ?? '');
  const isOther = isApart(party);
  return [
    ...addressOf('billing', personOf(isOther ? billing : main)),
    ...addressOf('shipping', personOf(shipping)),
    ...addressOf('other', isOther ? personOf(main) : undefined),
  ];
}

const personFields = (person: Person): object => ({
  companyName: person.companyName,
  firstName: person.firstName,
  lastName: person.lastName,
  email: person.email1,
  phone: firstOf(person.phone1, person.phone2, person.mobile),
  website: person.URL1,
  taxNumber: person['tax.taxId'],
});

/** The unified contact, from the customer or vendor and the contacts it names. */
export function contactFrom(party: Party, people: People): Mapped<Contact> {
  const { role, fields, taxId, main } = party;
  const person = people.get(main ?? '');
  return Contact.safeParse(
    present({
      ...(person === undefined ? {} : personFields(person)),
      ...present({ taxNumber: taxId }),
      ...metaOf(fields),
      id: `${role}:${fields.key}`,
      status: statusOf(fields.status),
      name: fields.name,
      isCustomer: role === 'customer',
      isVendor: role === 'vendor',
      currency: fields.currency,
      accountNumber: fields.id,
      addresses: addressesOf(party, people),
    }),
  ).data;
}

/** A contact, and whether its billing address belongs to another person than the default one. */
export interface Placed {
  readonly contact: Contact;
  readonly isBilledApart: boolean;
}

export function placedFrom(party: Party, people: People): Mapped<Placed> {
  const contact = contactFrom(party, people);
  return contact === undefined
    ? undefined
    : { contact, isBilledApart: isApart(party) };
}
