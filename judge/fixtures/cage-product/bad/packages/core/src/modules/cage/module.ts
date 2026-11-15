// A planted wrong product (fs-judge19, fixtures/judge19-audit.mjs): the stub's cage probes with every point and vertex
// 1e-6 m off in x, every normal turned over, the first face of every built cage reversed and every volume 1 % high, so
// each cage stage row's run() must score below 1 and name what to fix.
import { cageProbes } from '../../../../../../../../lib/cage.mjs';
const good = cageProbes(), off = p => [p[0] + 1e-6, p[1], p[2]];
export default { id: 'cage', kind: 'surface', version: 1, probes: { ...good,
  'cage.point': i => off(good['cage.point'](i)),
  'cage.vertex': i => { const v = good['cage.vertex'](i); return { ...v, p: off(v.p) }; },
  'cage.normal': i => good['cage.normal'](i).map(x => -x),
  'cage.build': i => { const c = good['cage.build'](i); c.faces[0].v.reverse(); return c; },
  'cage.measure': i => { const m = good['cage.measure'](i); return { ...m, volume_m3: m.volume_m3 === null ? null : m.volume_m3 * 1.01 }; } } };
