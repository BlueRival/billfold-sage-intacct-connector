// The settings of the company as the unified CompanyInfo. Written from the OpenAPI definition of
// https://developer.sage.com/intacct/apis/intacct/1/intacct-openapi (Company configuration, Company
// preferences, "Get company preferences", read 2026-12-27): the key is always `setup`. The country is
// a name and the time zone is a label, not codes, so countryCode and timeZone are left out. A company
// with its own accounting periods has no first month, and its reports would need its periods, so it is
// refused.

import { CompanyInfo } from '@billfold/server';
import { createError, err, ok } from '@billfold/server/connector';
import type { CompanyHandler } from '@billfold/server/connector';
import { z } from 'zod';
import { present } from './map/common';
import { objectRead } from './request';

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
] as const;

const Preferences = z.object({
  'ia::result': z.object({
    name: z.string(),
    legalName: z.string().nullish(),
    taxId: z.string().nullish(),
    accounting: z.object({
      baseCurrency: z.string(),
      firstFiscalMonth: z.enum(MONTHS),
    }),
  }),
});

export const company: CompanyHandler = {
  get: async ({ http, tenant }) => {
    const found = await http.json(
      objectRead('company-config/company-preference/setup', 'company.get'),
      Preferences,
    );
    if (!found.ok) {
      return found;
    }
    const { accounting, ...own } = found.value.value['ia::result'];
    const info = CompanyInfo.safeParse(
      present({
        tenantId: tenant.tenantId,
        name: own.name,
        legalName: own.legalName,
        homeCurrency: accounting.baseCurrency,
        fiscalYearStartMonth: MONTHS.indexOf(accounting.firstFiscalMonth) + 1,
        fiscalYearStartDay: 1,
        taxNumber: own.taxId,
      }),
    );
    return info.success ? ok(info.data) : err(createError('response_invalid'));
  },
};
