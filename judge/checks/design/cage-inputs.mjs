// Contract section 8, `cage-inputs`: the recorded inputs of a cage lie inside section 1's limits and describe one body with no
// pinched vertex and at most 400 faces. The judge replays them (lib/cage.mjs buildCage); a document whose inputs the contract
// refuses (divisions of 13, a removal that pinches a vertex, every face removed) should never have been made and scores 0.
import { buildCage, cageInputs } from '../../lib/cage.mjs';
export default { id: 'cage-inputs', applies: d => d.surface?.kind === 'cage', run(d) {
  try { const c = buildCage(cageInputs(d.surface)); return { score: 1, evidence: { faces: c.faces.length, vertices: c.vertices.length, primitive: d.surface.box_m !== undefined ? 'box' : 'torus' }, fix: '' }; }
  catch (error) { return { score: 0, evidence: { refused: String(error.message).slice(0, 200) }, fix: 'design_new refuses these inputs: keep the cage inside the limits of design_new.surface and remove faces so that one body without pinched vertices remains' }; }
} };
