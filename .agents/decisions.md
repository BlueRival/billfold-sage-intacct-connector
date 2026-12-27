# Decisions for Sage Intacct

The manual is https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api. The fields of each record are in the OpenAPI
definitions at https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi. Add `.md` to the address of a page of either
to get it as text.

## Decided

- The connector uses the REST API, version 1. The older XML API is not used.
- The id of a record is its `key`, which the system assigns and nobody can change. The `id` of a record, such as an account
  number, can be typed by the user, so it is `code`, `accountNumber` or `number` in the unified model.
- Every read is a query, also the read of one record, so that both have the same fields. `includePrivate` is on, so the
  records of every entity are read from the top level.
- A sign-in is for one company. Its id is the `cny_id` of the token, and its name is `company`.
- The lowest tier allows an application 6 open calls in a company. The connector uses 4.
- An invoice, a bill and an adjustment are documents that are owed, or credits when their total is below zero. The id says
  which object a document comes from: `invoice:<key>`, `bill:<key>` or `adjustment:<key>`.
- The tax of a document is its total less its lines, since the API gives no total of the tax.
- What a credit was used for comes from the payment details, without those of a draft or reversed payment.
- An advance is a payment with the id `advance:<key>`, and a payment has the id `payment:<key>`. Drafts are not read. A credit
  that is used in a payment is an allocation of the credit and not of the payment.
- A payment names its bank account by id. The ledger account is found in the checking, savings and card accounts, in this order.
- A refund is a customer refund, with an allocation for each credit and each advance in its details. An overpayment in them has no
  way back to its payment, so it is `unallocated`. The definitions have no refund of a vendor, so `vendor_refund` is absent.
- A new refund goes to the contact that the customer is billed at, else to the customer's own, since the API wants one.
- A new tax rate takes its place in the tax return, its ledger account and its side from the rate that `reportedLikeId` names, so
  that field is required. The limits of that rate are not taken. The name is the `id` of a tax detail, which a change does not take.
- A phone number that is missing is read from the second number or the mobile number, and the tax id of a vendor from its
  person. So clearing one clears each of them.
- New addresses are refused for a contact that is billed or paid at another person than its default one, also when that address is
  the only one.
- A change of a document names its currency only beside a new exchange rate.
- Reports are computed by core from ledger lines, since the API makes its own only as files. The ledger lines are the journal entry
  lines of the journals and adjustment journals of the accrual book.
- Journal entries are those of the module `2.GL`. A reversed entry stays posted, since its reversal is a second entry with a date
  of its own.

## Not settled: each needs a real company

1. Whether `audit.modifiedDateTime` can be filtered on. The manual says that every field can, apart from exceptions that it is
   not one of, and shows no example with a time.
2. Whether a query gives `contacts.default.key`, `sales.basePrice` and the other fields with a dot under these names, as the
   manual shows for `glJournal.id`.
3. Whether the old refresh token ends when a new one is given, and how long one lasts.
4. How a deleted record can be found.
5. Whether the key of an answer is always a text of digits.
6. Which accounts of a company have a category.
7. Whether a query for payment details can give the state of the payment (`arPayment.state`). The manual says that a query for
   an owned object can give the fields of its owner.
8. Whether a list of lines also holds the lines that the system makes for tax. The connector leaves them out when they say
   that they are tax (`isSubtotal`). A line of an adjustment does not say it: `isTax` is described as "whether the line item
   amount includes taxes".
9. Whether the total of an invoice includes the retainage of a construction company.
10. How many keys an `$in` filter takes.
11. Whether a document of a company with one currency names its currency. When it does not, the one of the company is used.
12. Whether the total of a payment (`txnCurrency.totalAmount`) leaves out the credits that are used in it.
13. Whether a later use of an advance is under `postedAdvance` of the payment details, and how a later use of an overpayment
    can be traced to its payment.
14. Whether an adjustment of payables that lowers what is owed to a vendor has a total below zero, as one of receivables does. The
    manual says only that adjustments "increase or decrease the amount you owe".
15. Which states of a payment to a vendor are in the ledger. The connector takes `confirmed`, `delivered` and `quickDelivery`.
16. How the use of a bill below zero for another bill is in the payment details. The connector takes `inlineBill`.
17. Whether the journal entry lines hold what the other modules post, one line for each line of a document or one for a whole
    day. The manual names the "module from which the journal entry originates".
18. Whether lines can be filtered by `journalEntry.glJournal.key`, which is the owner of an owner.
19. How the tax of a journal entry is posted, on top of the line or in it.
20. Whether a new customer or vendor makes its contact from `contacts.default` without an id for it, and whether a PATCH of the
    customer or vendor changes that contact.
21. Whether a null in a PATCH clears each text field. The manual marks some of them as nullable.
22. The error codes for a number or a name that is in use, and for a record that is in use. Until they are known, each is
    `rejected` with the reason `other`.
23. Whether an invoice takes a customer by key. The manual requires the id, so a write reads the id first.
24. Whether a document in another currency needs the type of its exchange rate beside the rate, and whether a new one can be sent
    as `posted` in a company that asks for approval.
25. Whether the date of a reversal can be the day after the document when that day is in the future.
26. Whether a payment to a vendor can be made as `confirmed`, and which text the API takes for its method. The manual shows both
    `Printed Check` and `creditCard`.
27. Whether a detail of a payment can use a credit without money, and how a payment of zero is kept.
28. Whether every company has the journal `GJ`. A company without it refuses each new journal entry.
29. The state of a payment to a vendor after its reversal. The answer of the action says `reversed`, which the states of a payment
    do not list.
30. Whether a new customer refund is posted at once with the state `posted`, and whether its total comes from its details. The
    example gives `baseCurrency.refundAmount` too.
31. How many decimals of `taxPercent` are kept, whether a tax detail that the system made or that a document uses can be changed or
    deleted, and whether two tax details can have the same `taxUniqueId`.
32. Whether a discount or a write-off lowers what is due of a document without a payment or a credit that names it. The aged
    reports of past days need every change (issue 24). Core checks each balance and refuses the report when one does not add up.
    A refund of an overpayment names no payment (above), so such a report is refused after one.
