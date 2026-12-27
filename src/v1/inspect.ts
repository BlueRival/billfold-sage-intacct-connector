// What one company lets this connection use. The token does not say what the user may do, and no page
// names a way to ask, so the adapter's own capabilities are given. A call that the user may not make
// answers 403, which is permission_denied.

import { capabilitiesOf, ok } from '@billfold/server/connector';
import type { Adapter, Inspection, Result } from '@billfold/server/connector';

export const inspect = async (adapter: Adapter): Promise<Result<Inspection>> =>
  await Promise.resolve(
    ok({ adapterId: adapter.id, capabilities: capabilitiesOf(adapter) }),
  );
