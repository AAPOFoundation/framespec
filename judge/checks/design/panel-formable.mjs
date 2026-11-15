// Cladding rationalisation: every panel with a recorded process can be formed by it under this profile.
//   process allowed   the profile lists it (conventional-2026: flat, cold-bent, moulded; robotic-forming adds robotic)
//   flat              the panel is flat within the surface tolerance (largest distance from its best-fit plane)
//   cold-bent, moulded, robotic  the membrane strain a flat sheet needs, |K| min(r^2 / 6, A(y1, g1), A(y2, g2)) (K the largest
//                     Gaussian curvature over the whole fabricated panel, border included, and its knot lines,
//                     lib/rationalise.mjs panelCurvature (fs-judge15, fs-judge16); r, y and g the panel's radius, half widths
//                     and middle-line geodesic curvatures, A(y, g) = y^2 (1/2 + g y / 6) / (1 - g y), panelStrain and
//                     membraneLengths (fs-judge16; until then r^2 / 6 with r half the longer corner diagonal)), within the
//                     profile's strain limit for that process; a cold-bent panel with a grid by the outer fibre's strain, the
//                     membrane strain plus the bending strain s kappa_max / 2 (fs-judge15, lib/rationalise.mjs panelStrain: s the
//                     sheet's thickness_mm, kappa_max the largest principal curvature over the whole panel; fs-judge14 held
//                     the larger of the two), which for a developable panel is the rule a cold-bent cylinder or cone already
//                     meets; without a sheet thickness it scores 0
//   moulded           the mould is shared by at least min_family panels (conventional-2026: 2, a reused-mould family)
//   robotic           the largest angle between a local normal and the best-fit plane within wall_angle_deg
// A moulded panel is measured on its mould cut to its outline; any other on its own grid, read on the design surface where
// the grid lies on it (every node within the record limit of its lattice point). A flat, cylinder or cone piece
// without a grid (fs-judge11, lib/rationalise.mjs plainPiece) is judged from its corners: flat by their distance from their
// best-fit plane (a curved kind declared flat by its sagitta), cold-bent by the bending strain s / 2R of the sheet's
// thickness s at its tightest radius R against strain.cold-bent; moulded or robotic without a grid cannot be measured and
// scores 0. Each panel's worst ratio goes on
// the usual ramp; a process the profile does not offer, or a single-panel mould where a family is required, scores 0.
import { blend, label, ramp } from '../../lib/api.mjs';
import { PROCESSES, bendStrain, fabricationOf, flatness, isRationalisedPanel, limitsOf, panelStrain, plainPiece, rationalised } from '../../lib/rationalise.mjs';
export default { id: 'panel-formable', applies: rationalised, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), tol = ctx.lim('cladding.surface_tolerance_m'), onLimit = L.grid_share * tol, family = new Map(), rows = [];
  for (const p of fab.keys()) if (p.mould !== undefined && p.mould !== null) family.set(String(p.mould), (family.get(String(p.mould)) ?? 0) + 1);
  for (const [p, f] of fab) { if (!isRationalisedPanel(p)) continue;
    const process = p.process ?? 'moulded', row = { id: p.id, process };
    if (!PROCESSES.includes(process) || !L.processes.includes(process)) { rows.push({ ...row, score: 0, why: `${process} is not a process ${ctx.profile.id} offers` }); continue; }
    if (f.error) { if (f.error !== 'panel has no square grid') rows.push({ ...row, score: 0, why: f.error }); continue; }
    if (f.nogrid) { const q = plainPiece(p), sheet = ctx.cladding.get(d.panels?.sheet), s = sheet?.thickness_mm / 1000;
      if (q.error) { rows.push({ ...row, score: 0, why: q.error }); continue; }
      let ratio, figure;
      if (process === 'flat') { ratio = q.off / tol; figure = `${(q.off * 1000).toFixed(1)} mm off flat`; }
      else if (process === 'cold-bent' && q.kind !== 'flat' && !(s > 0)) { rows.push({ ...row, score: 0, why: 'no sheet thickness to bend' }); continue; }
      else if (process === 'cold-bent') { const strain = bendStrain(s, q.radius), limit = L.strain['cold-bent']; ratio = strain / limit; figure = `bending strain ${strain.toFixed(4)} at radius ${q.radius.toFixed(2)} m against ${limit}`; }
      else { rows.push({ ...row, score: 0, why: `a ${process} panel needs its grid to be measured` }); continue; }
      rows.push({ ...row, ratio, score: ramp(ratio, ctx.params.bad_ratio, 1), why: figure }); continue; }
    if (process === 'moulded' && (family.get(String(p.mould)) ?? 0) < L.min_family) { rows.push({ ...row, score: 0, why: `its mould forms ${family.get(String(p.mould)) ?? 0} panel; ${ctx.profile.id} needs a family of ${L.min_family}` }); continue; }
    let ratio, figure;
    if (process === 'flat') { const off = flatness(f.grid).off; ratio = off / tol; figure = `${(off * 1000).toFixed(1)} mm off flat`; }
    else if (process === 'cold-bent') { const sheet = ctx.cladding.get(d.panels?.sheet), t = sheet?.thickness_mm / 1000, limit = L.strain['cold-bent'];
      if (!(t > 0)) { rows.push({ ...row, score: 0, why: 'no sheet thickness to bend' }); continue; }
      const e = panelStrain(f, t, onLimit); ratio = e.outer / limit;
      figure = `outer-fibre strain ${e.outer.toFixed(4)} (membrane ${e.membrane.toFixed(4)} + bending ${e.bending.toFixed(4)} at radius ${(1 / e.kmax).toFixed(3)} m) against ${limit}`; }
    else { const strain = panelStrain(f, 0, onLimit).membrane, limit = L.strain[process]; ratio = strain / limit; figure = `strain ${strain.toFixed(4)} against ${limit}`;
      if (process === 'robotic') { const wall = flatness(f.grid).wall, w = wall / L.wall_angle_deg; if (w > ratio) { ratio = w; figure = `wall angle ${wall.toFixed(1)} against ${L.wall_angle_deg} degrees`; } } }
    rows.push({ ...row, ratio, score: ramp(ratio, ctx.params.bad_ratio, 1), why: figure }); }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.score < a.score || (b.score === a.score && (b.ratio ?? Infinity) > (a.ratio ?? Infinity)) ? b : a));
  return { score: blend(rows.map(r => r.score), ctx.thresholds.aggregation),
    evidence: { panels: rows.length, not_formable: rows.filter(r => r.score < 1).length, worst: label(worst.id, 80), process: worst.process, ...(worst.ratio !== undefined ? { ratio: +worst.ratio.toFixed(4) } : {}), profile: ctx.profile.id },
    fix: worst.score < 1 ? `${label(worst.id)} (${worst.process}): ${worst.why}; choose a process this profile forms it by, or a smaller panel` : '' };
} };
