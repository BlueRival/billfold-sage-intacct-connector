// A user's file that loads the connector with require. It is type checked, never run.

import type { Connector } from '@billfold/server';
import { sageIntacct } from '@billfold/sage-intacct';

export const connector: Connector = sageIntacct;
