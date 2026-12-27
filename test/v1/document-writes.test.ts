import { InvoiceCreate, InvoiceUpdate, RemoteId } from '@billfold/server';
import type { Result } from '@billfold/server';
import type { HttpResponse } from '@billfold/server/connector';
import { describe, expect, it } from 'vitest';
import { bills } from '../../src/v1/payable';
import { creditNotes, invoices } from '../../src/v1/receivable';
import { callContext, mockHttp, pageOf, reply } from '../mock';

const DOWN = reply({}, 503);
const MADE = reply({ 'ia::result': { key: '292', id: '292' } }, 201);
const CONTACT = pageOf([{ key: '1', id: 'C-1' }]);

const header = (changes: object = {}) => ({
  key: '292',
  'customer.key': '1',
  'vendor.key': '1',
  invoiceDate: '2026-01-02',
  createdDate: '2026-01-02',
  dueDate: '2026-02-01',
  state: 'posted',
  'currency.txnCurrency': 'USD',
  totalTxnAmount: '10.00',
  totalTxnAmountDue: '10.00',
  ...changes,
});
const line = {
  key: '27',
  'invoice.key': '292',
  'bill.key': '292',
  'glAccount.key': '254',
  txnAmount: '10.00',
};
// What a read of the document asks for: the document, its lines and their taxes.
const read = (changes: object = {}): readonly HttpResponse[] => [
  pageOf([header(changes)]),
  pageOf([line]),
  pageOf([]),
];

const LINE = { accountId: '254', amount: 1000, tracking: [] };
const FIELDS = {
  contactId: 'customer:1',
  issueDate: '2026-01-02',
  dueDate: '2026-02-01',
  currency: 'USD',
  taxMode: 'none',
  lines: [LINE],
  post: false,
};

const id = RemoteId.parse('invoice:292');
const codeOf = <T>(found: Result<T>): string =>
  found.ok ? '' : found.error.code;
const bodies = (sent: ReturnType<typeof mockHttp>['sent']) =>
  sent.map(({ url, body }) => [
    url.replace('https://api.intacct.com/ia/api/v1/', ''),
    body?.kind === 'json' ? body.value : undefined,
  ]);

const create = async (changes: object, answers: readonly HttpResponse[]) => {
  const { http, sent } = mockHttp(answers);
  const input = InvoiceCreate.parse({ ...FIELDS, ...changes });
  return { found: await invoices.create(callContext(http), input, {}), sent };
};
const update = async (changes: object, answers: readonly HttpResponse[]) => {
  const { http, sent } = mockHttp(answers);
  const input = InvoiceUpdate.parse(changes);
  return { found: await invoices.update(callContext(http), id, input), sent };
};

const taxed = (...rates: readonly string[]) => ({
  taxMode: 'exclusive',
  lines: rates.map(taxRateId => ({ ...LINE, taxRateId })),
});
const tracked = (categoryId: string, optionId: string) => ({
  lines: [{ ...LINE, tracking: [{ categoryId, optionId }] }],
});
const solution = (key: string, solved: string) => ({
  key,
  'taxSolution.key': solved,
});

describe('a new document', () => {
  it('is a draft when it is not posted', async () => {
    const { found, sent } = await create({}, [CONTACT, MADE, ...read()]);
    expect(found.ok).toBe(true);
    expect(bodies(sent)[1]).toEqual([
      'objects/accounts-receivable/invoice',
      {
        customer: { id: 'C-1' },
        invoiceDate: '2026-01-02',
        dueDate: '2026-02-01',
        currency: { txnCurrency: 'USD' },
        lines: [{ txnAmount: '10.00', glAccount: { key: '254' } }],
        state: 'draft',
      },
    ]);
  });

  it('leaves the tax of a rate without an amount to the system', async () => {
    const { sent } = await create(taxed('sales:2'), [
      CONTACT,
      pageOf([solution('2', '1')]),
      DOWN,
    ]);
    expect(bodies(sent)[2]?.[1]).toMatchObject({
      taxSolution: { key: '1' },
      lines: [{ taxEntries: [{ orderEntryTaxDetail: { key: '2' } }] }],
    });
  });

  it('has no amount in a currency that has none', async () => {
    const { sent } = await create({ currency: 'XXX' }, [CONTACT, DOWN]);
    expect(bodies(sent)[1]?.[1]).toMatchObject({
      lines: [{ txnAmount: null }],
    });
  });

  it.each([
    ['a vendor', { contactId: 'vendor:1' }, [], 'rejected'],
    ['a contact without a key', { contactId: 'customer:x' }, [], 'rejected'],
    ['an unknown contact', {}, [pageOf([])], 'rejected'],
    ['no answer for the contact', {}, [DOWN], 'unavailable'],
    [
      'a rate and no tax',
      { ...taxed('sales:2'), taxMode: 'none' },
      [CONTACT],
      'unsupported',
    ],
    [
      'a tax amount without a rate',
      { lines: [{ ...LINE, taxAmount: 5 }] },
      [CONTACT],
      'unsupported',
    ],
    ['a rate for bills', taxed('purchases:2'), [CONTACT], 'rejected'],
    ['an unknown rate', taxed('sales:2'), [CONTACT, pageOf([])], 'rejected'],
    [
      'rates of two tax systems',
      taxed('sales:2', 'sales:3'),
      [CONTACT, pageOf([solution('2', '1'), solution('3', '4')])],
      'rejected',
    ],
    [
      'no answer for the rate',
      taxed('sales:2'),
      [CONTACT, DOWN],
      'unavailable',
    ],
    [
      'an unknown category',
      tracked('brand', 'brand:1'),
      [CONTACT],
      'unsupported',
    ],
    [
      'an option of another category',
      tracked('department', 'class:1'),
      [CONTACT],
      'unsupported',
    ],
  ])('fails with %s', async (_name, changes, answers, code) => {
    const { found } = await create(changes, answers);
    expect(codeOf(found)).toBe(code);
  });
});

describe('a change of a document', () => {
  it('sends only what changes', async () => {
    const { sent } = await update({ memo: '' }, [...read(), MADE, ...read()]);
    expect(bodies(sent)[3]).toEqual([
      'objects/accounts-receivable/invoice/292',
      { currency: { txnCurrency: 'USD' }, description: null },
    ]);
    expect(sent[3]?.retrySafe).toBe(true);
  });

  it('replaces the lines, and is not sent again by itself', async () => {
    const { sent } = await update({ lines: [LINE] }, [
      ...read(),
      MADE,
      ...read(),
    ]);
    expect(bodies(sent)[3]?.[1]).toMatchObject({
      lines: [
        { key: '27', 'ia::operation': 'delete' },
        { txnAmount: '10.00', glAccount: { key: '254' } },
      ],
    });
    expect(sent[3]?.retrySafe).toBe(false);
  });

  it('posts a draft with an action', async () => {
    const { found, sent } = await update({ post: true }, [
      ...read({ state: 'draft' }),
      MADE,
      ...read({ state: 'draft' }),
      MADE,
      ...read(),
    ]);
    expect(found.ok && found.value.status).toBe('open');
    expect(bodies(sent)[7]).toEqual([
      'workflows/accounts-receivable/invoice/submit',
      { key: '292' },
    ]);
  });

  it.each([
    ['a draft again', { post: false }, read(), 'unsupported'],
    ['another tax mode', { taxMode: 'exclusive' }, read(), 'unsupported'],
    ['an unknown contact', { contactId: 'x' }, read(), 'rejected'],
    ['no such document', {}, [pageOf([])], 'not_found'],
    ['no answer', { memo: 'x' }, [...read(), DOWN], 'unavailable'],
  ])('fails with %s', async (_name, changes, answers, code) => {
    const { found } = await update(changes, answers);
    expect(codeOf(found)).toBe(code);
  });
});

describe('a void', () => {
  it.each([
    ['today', '2025-12-01', '2026-01-01'],
    ['the day after a later document', '2026-03-31', '2026-04-01'],
  ])('reverses on %s', async (_name, createdDate, reverseDate) => {
    const { http, sent } = mockHttp([
      ...read({ createdDate }),
      MADE,
      ...read({ createdDate, state: 'reversed' }),
    ]);
    const bill = RemoteId.parse('bill:292');
    const found = await bills.void(callContext(http), bill);
    expect(found.ok && found.value.status).toBe('void');
    expect(bodies(sent)[3]).toEqual([
      'workflows/accounts-payable/bill/reverse',
      { key: '292', reverseDate },
    ]);
  });

  it('of a void document does nothing', async () => {
    const { http, sent } = mockHttp(read({ state: 'reversed' }));
    const found = await invoices.void(callContext(http), id);
    expect(found.ok).toBe(true);
    expect(sent).toHaveLength(3);
  });

  it('fails with the answer of the action', async () => {
    const { http } = mockHttp([...read(), DOWN]);
    const found = await invoices.void(callContext(http), id);
    expect(codeOf(found)).toBe('unavailable');
  });
});

it('deletes a credit from the object that its id names', async () => {
  const { http, sent } = mockHttp([reply('', 204)]);
  await creditNotes.delete(callContext(http), id);
  expect(bodies(sent)).toEqual([
    ['objects/accounts-receivable/invoice/292', undefined],
  ]);
});
