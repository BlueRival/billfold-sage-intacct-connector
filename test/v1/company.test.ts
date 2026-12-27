import { describe, expect, it } from 'vitest';
import { company } from '../../src/v1/company';
import { callContext, mockHttp, reply } from '../mock';

const settings = (changes: object) =>
  reply(
    JSON.stringify({
      'ia::result': {
        name: 'Northwind Bakery',
        legalName: 'Northwind Bakery Ltd',
        taxId: 'CO1000002',
        accounting: { baseCurrency: 'USD', firstFiscalMonth: 'march' },
        ...changes,
      },
    }),
  );

describe('the company', () => {
  it('has the currency and the first month of its year', async () => {
    const { http, sent } = mockHttp([settings({})]);
    const found = await company.get(callContext(http));
    expect(found.ok && found.value).toEqual({
      tenantId: 'northwind',
      name: 'Northwind Bakery',
      legalName: 'Northwind Bakery Ltd',
      homeCurrency: 'USD',
      fiscalYearStartMonth: 3,
      fiscalYearStartDay: 1,
      taxNumber: 'CO1000002',
    });
    expect(sent[0]?.url).toBe(
      'https://api.intacct.com/ia/api/v1/objects/company-config/company-preference/setup',
    );
  });

  it.each([
    [
      'its own accounting periods',
      settings({ accounting: { baseCurrency: 'USD', firstFiscalMonth: null } }),
      'response_invalid',
    ],
    ['no name', settings({ name: '' }), 'response_invalid'],
    ['settings the user may not see', reply({}, 403), 'permission_denied'],
  ])('is refused with %s', async (_what, answer, code) => {
    const found = await company.get(callContext(mockHttp([answer]).http));
    expect(found.ok ? '' : found.error.code).toBe(code);
  });
});
