# @billfold/sage-intacct

The Sage Intacct connector of [Billfold](https://bluerival.com/oss/billfold), which puts one interface in front of many online
accounting systems.

**It is in work, and it is not on npm yet.** It signs in, and reads the company, the chart of accounts, the items and the
contacts. It has been tested with mocked answers only, written from Sage's published definitions, and not yet against a
real company. It is released once it has passed the client suite of Billfold there. The work is tracked in
[BlueRival/billfold#21](https://github.com/BlueRival/billfold/issues/21).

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

- Nothing is written yet, and bills, vendor credits, bill payments, journal entries, ledger lines and reports are not read yet.
- One sign-in reaches one company, at its top level. The records of every entity of the company are read together.
- Contacts are the customers and the vendors, each as a contact of its own. A customer or vendor that takes no new
  transactions is archived.
- An account says only whether it is on the balance sheet or the income statement, and its normal side. Its category gives a
  closer type where the company has categories. Without one, an account on the credit side of the balance sheet is read as a
  current liability, unless the year closes into it.
- The API does not tell a product from a service, so an item that is not counted in stock is `non_inventory`. An item is read
  without its accounts and its tax rate.
- An adjustment that raises what a customer owes is read as an invoice, and an invoice below zero as a credit note. The lines
  of both have an amount, and no quantity or price.
- An advance from a customer is read as a payment. Payments that are drafts are not read. What is left of a payment that was more
  than its documents stays unallocated, also after it was used later.
- The company is read without its country and time zone, since Sage Intacct gives names for them and no codes. A company with
  its own accounting periods is refused.

Billfold is not affiliated with or endorsed by Sage.

## Contribute

[CONTRIBUTING.md](https://github.com/BlueRival/billfold-sage-intacct-connector/blob/main/CONTRIBUTING.md) covers how to build
and test the connector, how to open a pull request, who may merge it and how a change is released.

## Security

Report a vulnerability privately as described in
[SECURITY.md](https://github.com/BlueRival/billfold-sage-intacct-connector/blob/main/SECURITY.md).

## License

MIT. See [LICENSE](https://github.com/BlueRival/billfold-sage-intacct-connector/blob/main/LICENSE).
