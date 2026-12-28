# @billfold/sage-intacct

<img src="https://bluerival.com/oss/billfold/_assets/_mascot/icon_center_300.png" alt="The Billfold emperor penguin" width="180" align="right">

[![Release](https://github.com/BlueRival/billfold-sage-intacct-connector/actions/workflows/release.yml/badge.svg)](https://github.com/BlueRival/billfold-sage-intacct-connector/actions/workflows/release.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/BlueRival/billfold-sage-intacct-connector/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/billfold-sage-intacct-connector)

**Reads and writes the books of a Sage Intacct company through the one interface of Billfold.**

[Documentation](https://bluerival.com/oss/billfold) | [Change log](https://github.com/BlueRival/billfold-sage-intacct-connector/blob/main/CHANGELOG.md)

This is the Sage Intacct connector for [Billfold](https://bluerival.com/oss/billfold), on the REST API of Sage Intacct. **It is in
work, and it is not on npm yet.** It was written from Sage's published definitions and tested with mocked answers only. It is
released once a trial company has answered what the documentation leaves out. Billfold is not affiliated with or endorsed by Sage.

- **One export:** the package gives you `sageIntacct`, which you pass to the functions of `@billfold/server`.
- **One company:** a sign-in reaches one company, with the records of all its entities.
- **Reports:** Billfold computes them from the ledger lines of the accrual book.
- **Typed:** ships its types, for `import` and for `require`.

<br clear="right">

## Install

```sh
npm install @billfold/server @billfold/sage-intacct
```

Node.js 22.18.0 or newer. The first two numbers of the version must match those of `@billfold/server`.

## Quick start

```ts
import { startSignIn } from '@billfold/server';
import { sageIntacct } from '@billfold/sage-intacct';

const started = await startSignIn({
  connector: sageIntacct,
  options: { clientId: 'your client ID', clientSecret: 'your client secret' },
  access: 'read',
  redirectUri: 'https://app.test/callback',
  state: 'a value that ties the answer to this user',
});
if (started.ok) {
  console.log(started.value.url); // Send the user to this address.
}
```

## Register an application at Sage

1. Get a Sender ID from Sage, which Sage also calls a Web Services license. Customers and partners of Sage Intacct get one.
2. Sign in to the [Sage Developer Console](https://developer.sage.com), enroll your organization for Sage Intacct with that
   Sender ID, and create an application.
3. Add your host's sign-in callback URL to the application.
4. Copy the client ID and the client secret.

## Settings

| Key            | What it is                                 |
| -------------- | ------------------------------------------ |
| `clientId`     | The client ID from the application's page. |
| `clientSecret` | The client secret from the same page.      |

## Known gaps

- A new credit note or vendor credit is an adjustment below zero. What a credit is used for is set with a payment.
- A new payment names the ledger account of a bank account. Money from a customer can also go to an account for undeposited funds.
  A payment is made with the method `eft`, has to be for at least one document, and does not change once it is made.
- A refund to a customer pays back credits and advances, for its whole amount, and does not change once it is made. It goes to the
  contact that the customer is billed at. What was paid back of a payment that was more than its documents is read as
  unallocated. The API has no refunds from vendors.
- A bill below zero cannot be used as a credit in a payment to a vendor. An adjustment can.
- A new journal entry goes into the journal `GJ`, and needs a memo. It stays a draft or posted, as it was made. It can be deleted
  and not voided.
- A document is written with amounts without tax, and each line needs an account. A posted document is voided as of today, or as
  of the day after it when that is later.
- A new account has one of six types: current asset, current liability, receivable, payable, income or expense. For income and
  expense, the company must have exactly one account that the year closes into.
- A new tax rate names one that is there already, and is reported where that one is. It is for sales or for purchases, as that one
  is. Its name stays.
- A new item is not counted in stock. A new contact is a customer or a vendor, with one billing address at most.
- The code of an account or an item, and the account number of a contact, are set when it is made and stay.
- One sign-in reaches one company, at its top level. The records of every entity of the company are read together.
- Contacts are the customers and the vendors, each as a contact of its own. A customer or vendor that takes no new
  transactions is archived.
- An account says only whether it is on the balance sheet or the income statement, and its normal side. Its category gives a
  closer type where the company has categories. Without one, an account on the credit side of the balance sheet is read as a
  current liability, unless the year closes into it.
- The API does not tell a product from a service, so an item that is not counted in stock is `non_inventory`. An item is read
  without its accounts and its tax rate.
- An adjustment that raises what is owed is read as an invoice or a bill, and an invoice or a bill below zero as a credit. The
  lines of all have an amount, and no quantity or price.
- An advance is read as a payment. Payments that are drafts or wait for approval are not read. What is left of a payment that was more
  than its documents stays unallocated, also after it was used later.
- Reports are computed from the ledger lines of the accrual book. Books for tax or for another standard are left out. A company
  whose entities keep their books in different currencies has no ledger here.
- A ledger line names its journal entry only when a person made the entry. The lines that other modules post have the source
  `other`.
- A journal entry with lines in several currencies is read in the currency of the company. The tax of its lines is not read.
- The company is read without its country and time zone, since Sage Intacct gives names for them and no codes. A company with
  its own accounting periods is refused.

## Contribute

[CONTRIBUTING.md](https://github.com/BlueRival/billfold-sage-intacct-connector/blob/main/CONTRIBUTING.md) covers how to build
and test the connector, how to open a pull request, who may merge it and how a change is released.

## Security

Report a vulnerability privately as described in
[SECURITY.md](https://github.com/BlueRival/billfold-sage-intacct-connector/blob/main/SECURITY.md).

## License

Apache License 2.0. If you need a different license, write to oss@bluerival.com and we will discuss the details.

See [LICENSE](https://github.com/BlueRival/billfold-sage-intacct-connector/blob/main/LICENSE) and [NOTICE](https://github.com/BlueRival/billfold-sage-intacct-connector/blob/main/NOTICE).
