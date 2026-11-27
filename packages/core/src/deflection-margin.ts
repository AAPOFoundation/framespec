import { readJson } from '../../../judge/lib/api.mjs';

// Read the same locked policy as check-run; keep this statement in export files, outside compact replies.
const thresholds = readJson(new URL('../../../judge/thresholds.json', import.meta.url));
const ratio = thresholds.checks['prelim-purlin-deflection'].params.footed_hard_ratio;
export const DEFLECTION_MARGIN = `Purlin and rib deflection use an interim margin: footed members are refused above ${ratio} of the allowed deflection, pending an engineer's figure (preliminary).`;
