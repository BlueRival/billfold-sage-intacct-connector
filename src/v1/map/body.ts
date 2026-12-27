// What every body of a write needs. A PATCH changes the fields that are sent. The manual says for some
// text fields that they can be null, so an empty text is sent as null.

import type { JsonValue } from '@billfold/server/connector';

export type Body = Readonly<Record<string, JsonValue>>;

type Fields = Readonly<Record<string, JsonValue | undefined>>;

/** The fields that have a value, with an empty text as null. */
export const given = (fields: Fields): Body =>
  Object.fromEntries(
    Object.entries(fields).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value === '' ? null : value]],
    ),
  );

/** The fields that have a value as one object, or nothing when none has. */
export function group(fields: Fields): Body | undefined {
  const body = given(fields);
  return Object.keys(body).length === 0 ? undefined : body;
}

export const STATUSES = { active: 'active', archived: 'inactive' } as const;
