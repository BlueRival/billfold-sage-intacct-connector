// What every mapping needs.

import type { RecordStatus } from '@billfold/server';
import { z } from 'zod';

/** A mapped record, or nothing when a value of the record cannot be mapped. */
export type Mapped<R> = R | undefined;

/** The same fields without those that have no value, since an optional field is left out. */
export const present = (fields: object): object =>
  Object.fromEntries(
    Object.entries(fields).filter(
      ([, value]) => value !== undefined && value !== null && value !== '',
    ),
  );

/** The fields that every record has: its system key and when it was made and changed. */
export const Meta = {
  key: z.string(),
  'audit.createdDateTime': z.string().nullish(),
  'audit.modifiedDateTime': z.string().nullish(),
};
const MetaObject = z.object(Meta);

/** The unified id and times of a record. */
export const metaOf = (record: z.infer<typeof MetaObject>): object => ({
  id: record.key,
  createdAt: record['audit.createdDateTime'],
  updatedAt: record['audit.modifiedDateTime'],
});

/** The unified status. Only an active record can be used in a new document. */
export const statusOf = (status: string | null | undefined): RecordStatus =>
  status === 'active' ? 'active' : 'archived';
