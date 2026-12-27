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
- Reports are computed by core from ledger lines.

## Not settled: each needs a real company

1. Whether `audit.modifiedDateTime` can be filtered on. The manual says that every field can, apart from exceptions that it is
   not one of, and shows no example with a time.
2. Whether a query gives `contacts.default.key`, `sales.basePrice` and the other fields with a dot under these names, as the
   manual shows for `glJournal.id`.
3. Whether the old refresh token ends when a new one is given, and how long one lasts.
4. How a deleted record can be found.
5. Whether the key of an answer is always a text of digits.
6. Which accounts of a company have a category.
