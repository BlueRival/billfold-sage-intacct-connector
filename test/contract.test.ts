import { describe, expect, it } from 'vitest';
import * as sageIntacctModule from '../src';
import { runConnectorContract } from '@billfold/server/testkit';
import { SETTINGS } from './mock';

describe('the Sage Intacct connector', () => {
  it('keeps the connector contract', async () => {
    const faults = await runConnectorContract({
      module: sageIntacctModule,
      options: SETTINGS,
      fixtures: 'test/fixtures',
    });
    expect(faults).toEqual([]);
  });
});
