// Rationalisation: fewer distinct members cost less. A type is section + shape + measured length and radius to the millimetre.
import { memberGeom } from '../../lib/geom.mjs';
export default { id: 'member-unique-types', run(d) {
  const members = d.frame?.members ?? []; if (!members.length) return null;
  const types = new Set(members.map(m => { const g = memberGeom(m); return `${m.section}:${m.shape}:${Math.round(g.length * 1000)}:${Number.isFinite(g.radius) ? Math.round(g.radius * 1000) : 0}`; }));
  const n = members.length, u = types.size;
  return { score: n > 1 ? 1 - (u - 1) / (n - 1) : 1, evidence: { members: n, unique_types: u },
    fix: u > 1 ? `${u} distinct members among ${n}; even spacing and a repeated profile make more of them identical` : '' };
} };
