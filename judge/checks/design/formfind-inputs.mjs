import { fdmInputs } from '../../lib/fdm.mjs';
export default { id: 'formfind-inputs', applies: d => d.surface?.kind === 'formfind', run(d) {
  try { const supports = fdmInputs(d.surface); return { score: 1, evidence: { nodes: supports.length, supported: supports.filter(Boolean).length }, fix: '' }; }
  catch (error) { return { score: 0, evidence: { invalid: String(error.message).slice(0, 160) }, fix: 'refuse inputs outside the form-finding contract; use positive dimensions, loads and densities and noncollinear supported nodes' }; }
} };
