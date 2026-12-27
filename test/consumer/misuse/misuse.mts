// Wrong uses of the connector that must not compile. Each ends with a comment that says so, and
// lint/must-not-compile.mts checks that the compiler reports an error on each such line and
// on no other. It is type checked, never run.

import * as everything from '@billfold/sage-intacct';
import { sageIntacct } from '@billfold/sage-intacct';

export const only: 'sageIntacct' =
  'sageIntacct' satisfies keyof typeof everything;

export const more: keyof typeof everything = 'classify'; // does not compile: the package exports the connector and nothing else

export function edit(): void {
  sageIntacct.manifest = { ...sageIntacct.manifest, name: 'Books' }; // does not compile: a connector cannot be changed
}

export const chosen = sageIntacct.configure('client-1'); // does not compile: options are named
