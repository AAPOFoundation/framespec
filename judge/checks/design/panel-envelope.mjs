// Cladding rationalisation: every panel with a recorded process, with its forming allowance, fits that process's machine
// envelope under this profile (thresholds.json rationalise.profiles.<id>.envelope, placeholders, verified:false). The panel
// (its mould cut, or its own grid) is boxed in its best-fit plane at in-plane turns of 5 degrees; length and width each gain
// the allowance on both sides, depth is the spread across the plane, and the box that fits best is held against the envelope
// (longest side against longest side). A piece without a grid is boxed from its corners, its depth the larger of the corners'
// and its sagitta (lib/rationalise.mjs plainPiece, fs-judge11). Processes the profile does not offer are panel-formable's to report.
import { blend, label, ramp } from '../../lib/api.mjs';
import { envelopeRatio, fabricationOf, isRationalisedPanel, limitsOf, plainPiece, rationalised } from '../../lib/rationalise.mjs';
export default { id: 'panel-envelope', applies: rationalised, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), rows = [];
  for (const [p, f] of fab) { if (!isRationalisedPanel(p) || f.error) continue;
    const process = p.process ?? 'moulded', env = L.envelope[process]; if (!env || !L.processes.includes(process)) continue;
    let box; if (f.nogrid) { const q = plainPiece(p); if (q.error) continue; box = envelopeRatio([q.points.slice(0, 2), [q.points[3], q.points[2]]], env); const depth = Math.max(box.depth_m, q.sagitta); box = { ...box, depth_m: depth, ratio: Math.max(box.ratio, depth / env.depth_m) }; }
    else box = envelopeRatio(f.grid, env); rows.push({ id: p.id, process, env, ...box, score: ramp(box.ratio, ctx.params.bad_ratio, 1) }); }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio > a.ratio ? b : a)), mm = x => +x.toFixed(3);
  return { score: blend(rows.map(r => r.score), ctx.thresholds.aggregation),
    evidence: { panels: rows.length, over: rows.filter(r => r.ratio > 1).length, worst: label(worst.id, 80), process: worst.process, box_m: [mm(worst.length_m), mm(worst.width_m), mm(worst.depth_m)], envelope_m: [worst.env.length_m, worst.env.width_m, worst.env.depth_m], ratio: +worst.ratio.toFixed(4) },
    fix: worst.ratio > 1 ? `${label(worst.id)} needs ${mm(worst.length_m)} x ${mm(worst.width_m)} x ${mm(worst.depth_m)} m with allowance; the ${worst.process} envelope is ${worst.env.length_m} x ${worst.env.width_m} x ${worst.env.depth_m} m: split the panel` : '' };
} };
