import { checkConnector } from '@billfold/server/connector';
import { describe, expect, it } from 'vitest';
import { sageIntacct } from '../src';
import { SETTINGS } from './mock';

describe('the options of the Sage Intacct connector', () => {
  it('describe the connector without a fault', () => {
    expect(checkConnector(sageIntacct, SETTINGS)).toEqual([]);
  });

  it('configure the connector with one adapter', () => {
    const configured = sageIntacct.configure(SETTINGS);
    expect(
      configured.ok && configured.value.adapters.map(({ id }) => id),
    ).toEqual(['v1']);
  });

  it('name each option that is missing or not known', () => {
    const configured = sageIntacct.configure({
      clientId: 'client-1',
      extra: 'x',
    });
    expect(configured.ok ? [] : configured.error.issues).toEqual([
      {
        path: 'clientSecret',
        message: 'It is missing, or it is not one of the values allowed.',
      },
      { path: 'extra', message: 'There is no such option.' },
    ]);
  });
});
