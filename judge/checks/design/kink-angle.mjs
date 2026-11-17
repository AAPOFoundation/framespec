// Cladding rationalisation: across every border two panels share, the angle between their fabricated surfaces' normals at the
// outline's grid points, after each panel is re-posed on its mould (a panel not on a mould is its own grid: its bilinear cells,
// fs-judge13). Each border is
// held at its largest angle against the profile's kink_deg (a placeholder from glass practice, verified:false). Borders
// where either panel cannot be built are left to mould-reuse and counted in the evidence as unmeasured. Borders are paired on
// the design surface (lib/rationalise.mjs surfaceEdges) piecewise (fs-judge12): each stretch of border a neighbour covers is
// measured against that neighbour, so a T-junction is two measured stretches. A rationalised panel's interior border length
// that no neighbour covers (a hole or a gap) is unmeasured and scores 0, one row per stretch (fs-judge11), since the seam
// there is never measured; the evidence gives the covered and uncovered length. Between the stretch samples the kink is
// bounded (fs-judge14, lib/rationalise.mjs seamBound) and each row scores the bound (kink_deg sampled, bound_deg bounded). An
// own-grid panel on the design surface takes the surface's normal at the projected parameter; one off it takes its cell's own
// normal, and the seam is judged against kink_deg plus half of each such cell's chord angle (chord_allowance_deg).
// fs-judge17: such a panel's point and normal at a seam are the design surface's at the stretch's own parameter, clamped into
// its region (lib/rationalise.mjs seamBound), and its p-curve S along that parameter, bounded as a mould's.
// fs-judge22 (review s15 finding 2b): on a cage every panel is read, paired by lib/cage.mjs cageEdges; each own grid is its cells at the
// stretch's parameter, and its chord allowance takes the skin's normals at the cell's lattice corners (cageEdges chord).
// fs-judge22: on a cage a border the judge cannot read (a panel with an error, or with neither a square grid nor four corners) scores 0,
// since its seam is never measured (a P1 on 3 x 5 was skipped and accepted at 0.882); elsewhere it is left to the other rows as before.
// fs-judge26 (fs-cage-ops finding 1): across a declared sharp edge of a cage the kink is read against the skin's own fold there (lib/rationalise.mjs
// seamBound, foldRot): panels that follow the fold read 0, panels folded past it read the excess; any other edge reads as before.
import { blend, label, ramp } from '../../lib/api.mjs';
import { fabricationOf, limitsOf, seamDesign, seamEdges, seamOf, seamPanel } from '../../lib/rationalise.mjs';
export default { id: 'kink-angle', applies: seamDesign, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), rows = [], tol = ctx.lim('cladding.surface_tolerance_m');
  const opts = { onLimit: L.grid_share * tol, cellLimit: tol, gapEps: L.bound_share * L.divergence_m, kinkEps: L.bound_share * L.kink_deg, gapLimit: L.divergence_m, kinkLimit: L.kink_deg, share: L.bound_share }; let unmeasured = 0, covered = 0;
  const E = seamEdges(d, (d.panels?.items ?? []).filter(p => p && typeof p === 'object')), unpaired = E.open.filter(e => seamPanel(d, e.panel));
  for (const [k, e] of E.pairs.entries()) {
    if (!seamPanel(d, e.a) && !seamPanel(d, e.b)) continue;
    covered += e.length_m ?? 0;
    const fa = fab.get(e.a), fb = fab.get(e.b); if (fa.error || fb.error || fa.nogrid || fb.nogrid) { unmeasured++; if (d.surface?.kind === 'cage') rows.push({ id: `${e.a.id}|${e.b.id}`, kink: Infinity, sampled: Infinity, limit: L.kink_deg, score: 0, unread: true }); continue; }
    const s = seamOf(d, k, e, fa, fb, opts), limit = L.kink_deg + s.allow;
    rows.push({ id: `${e.a.id}|${e.b.id}`, kink: s.kinkBound, sampled: s.kink, limit, score: ramp(s.kinkBound / limit, ctx.params.bad_ratio, 1) }); }
  if (!rows.length && !unpaired.length) return null;
  const scores = [...rows.map(r => r.score), ...unpaired.map(() => 0)], lone = unpaired[0] ? label(unpaired[0].panel.id, 80) : undefined;
  const lengths = E.onSurface ? { covered_m: +covered.toFixed(3), uncovered_m: +unpaired.reduce((t, e) => t + e.length_m, 0).toFixed(3) } : {};
  const open = `${lone} has a stretch of border that no neighbour covers and that is not on the skin edge (${lengths.uncovered_m} m in all): close the hole or gap so that every interior border faces a neighbour`;
  if (!rows.length) return { score: blend(scores, ctx.thresholds.aggregation), evidence: { borders: 0, unmeasured: unpaired.length, unpaired: unpaired.length, unpaired_panel: lone, ...lengths, limit_deg: L.kink_deg }, fix: open };
  const sorted = rows.map(r => r.sampled).sort((a, b) => a - b), p95 = sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)], worst = rows.reduce((a, b) => (b.kink / b.limit > a.kink / a.limit ? b : a));
  return { score: blend(scores, ctx.thresholds.aggregation),
    evidence: { borders: rows.length, over: rows.filter(r => r.kink > r.limit).length, unmeasured: unmeasured + unpaired.length, unpaired: unpaired.length, ...(lone ? { unpaired_panel: lone } : {}), ...lengths, worst: label(worst.id, 80), kink_deg: +worst.sampled.toFixed(3), bound_deg: +worst.kink.toFixed(3), p95_deg: +p95.toFixed(3), limit_deg: L.kink_deg, ...(worst.limit > L.kink_deg ? { chord_allowance_deg: +(worst.limit - L.kink_deg).toFixed(3) } : {}) },
    fix: worst.unread ? `${label(worst.id)}: a panel there has no grid the judge can read at that border (a square grid, or four corners): rerun panels_set` : worst.kink > worst.limit ? `${label(worst.id)} meet at a ${worst.sampled.toFixed(1)} degree kink; the limit is ${+worst.limit.toFixed(3)} degrees (${worst.kink.toFixed(1)} degrees bounded between samples): ${d.surface?.kind === 'cage' ? 'rerun panels_set with a smaller max_width_m' : 're-pose the panels or give them closer moulds'}`
      : lone ? open : '' };
} };
