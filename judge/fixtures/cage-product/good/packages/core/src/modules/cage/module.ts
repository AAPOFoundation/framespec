// A planted product (fs-judge19, fixtures/judge19-audit.mjs): a cage module whose probes are the judge's own stub, so each
// cage stage row's run() reads a product tree and must score 1 with no advice.
import { cageProbes } from '../../../../../../../../lib/cage.mjs';
export default { id: 'cage', kind: 'surface', version: 1, probes: cageProbes() };
