// Cladding rationalisation: every panel with a recorded process can be formed by it under this profile.
//   process allowed   the profile lists it (conventional-2026: flat, cold-bent, moulded; robotic-forming adds robotic)
//   flat              the panel is flat within the surface tolerance (largest distance from its best-fit plane)
//   cold-bent, moulded, robotic  the membrane strain a flat sheet needs, |K| r^2 / 6 (lib/rationalise.mjs strainOf: K the
//                     largest Gaussian curvature of a least-squares quadric at the interior grid points, r half the longer
//                     corner diagonal), within the profile's strain limit for that process
//   moulded           the mould is shared by at least min_family panels (conventional-2026: 2, a reused-mould family)
//   robotic           the largest angle between a local normal and the best-fit plane within wall_angle_deg
// A moulded panel is measured on its mould cut to its outline; any other on its own grid. Each panel's worst ratio goes on
// the usual ramp; a process the profile does not offer, or a single-panel mould where a family is required, scores 0.
import { blend, label, ramp } from '../../lib/api.mjs';
import { PROCESSES, fabricationOf, flatness, isRationalisedPanel, limitsOf, rationalised, strainOf } from '../../lib/rationalise.mjs';
export default { id: 'panel-formable', applies: rationalised, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), tol = ctx.lim('cladding.surface_tolerance_m'), family = new Map(), rows = [];
  for (const p of fab.keys()) if (p.mould !== undefined && p.mould !== null) family.set(String(p.mould), (family.get(String(p.mould)) ?? 0) + 1);
  for (const [p, f] of fab) { if (!isRationalisedPanel(p)) continue;
    const process = p.process ?? 'moulded', row = { id: p.id, process };
    if (!PROCESSES.includes(process) || !L.processes.includes(process)) { rows.push({ ...row, score: 0, why: `${process} is not a process ${ctx.profile.id} offers` }); continue; }
    if (f.error) { if (f.error !== 'panel has no square grid') rows.push({ ...row, score: 0, why: f.error }); continue; }
    if (process === 'moulded' && (family.get(String(p.mould)) ?? 0) < L.min_family) { rows.push({ ...row, score: 0, why: `its mould forms ${family.get(String(p.mould)) ?? 0} panel; ${ctx.profile.id} needs a family of ${L.min_family}` }); continue; }
    let ratio, figure;
    if (process === 'flat') { const off = flatness(f.grid).off; ratio = off / tol; figure = `${(off * 1000).toFixed(1)} mm off flat`; }
    else { const strain = strainOf(f.grid), limit = L.strain[process]; ratio = strain / limit; figure = `strain ${strain.toFixed(4)} against ${limit}`;
      if (process === 'robotic') { const wall = flatness(f.grid).wall, w = wall / L.wall_angle_deg; if (w > ratio) { ratio = w; figure = `wall angle ${wall.toFixed(1)} against ${L.wall_angle_deg} degrees`; } } }
    rows.push({ ...row, ratio, score: ramp(ratio, ctx.params.bad_ratio, 1), why: figure }); }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.score < a.score || (b.score === a.score && (b.ratio ?? Infinity) > (a.ratio ?? Infinity)) ? b : a));
  return { score: blend(rows.map(r => r.score), ctx.thresholds.aggregation),
    evidence: { panels: rows.length, not_formable: rows.filter(r => r.score < 1).length, worst: label(worst.id, 80), process: worst.process, ...(worst.ratio !== undefined ? { ratio: +worst.ratio.toFixed(4) } : {}), profile: ctx.profile.id },
    fix: worst.score < 1 ? `${label(worst.id)} (${worst.process}): ${worst.why}; choose a process this profile forms it by, or a smaller panel` : '' };
} };
