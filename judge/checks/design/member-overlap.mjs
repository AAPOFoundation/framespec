// No two members occupy the same line: a member whose curve runs along another's (five points between its ends all within the
// node tolerance of the other) is doubled, and the schedule would order it twice. Members that cross or meet are not counted.
import { label } from '../../lib/api.mjs';
import { add, memberGeom, mul, pointLineDist, sub } from '../../lib/geom.mjs';
export default { id: 'member-overlap', run(d, ctx) {
  const tol = ctx.thresholds.frame.node_tol_m, g = [];
  for (const m of d.frame?.members ?? []) { let line; try { line = memberGeom(m, 24).line; } catch { continue; }
    const at = t => { const x = t * (line.length - 1), k = Math.min(line.length - 2, Math.floor(x)); return add(line[k], mul(sub(line[k + 1], line[k]), x - k)); };
    const lo = [0, 1, 2].map(k => Math.min(...line.map(p => p[k])) - tol), hi = [0, 1, 2].map(k => Math.max(...line.map(p => p[k])) + tol);
    g.push({ id: m.id, line, inner: [0.1, 0.3, 0.5, 0.7, 0.9].map(at), lo, hi }); }
  if (!g.length) return null;
  const doubled = new Set(), within = (a, b) => a.inner.every(p => p.every((x, k) => x >= b.lo[k] && x <= b.hi[k]) && pointLineDist(p, b.line) <= tol);
  for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) if (within(g[i], g[j]) || within(g[j], g[i])) { doubled.add(g[i].id); doubled.add(g[j].id); }
  const mix = ctx.thresholds.aggregation, share = doubled.size / g.length;
  return { score: mix.mean * (1 - share) + mix.min * (doubled.size ? 0 : 1), evidence: { members: g.length, doubled: doubled.size, first: label([...doubled][0] ?? null, 80) },
    fix: doubled.size ? `${label([...doubled][0])} and ${doubled.size - 1} more lie along another member; list each member once` : '' };
} };
