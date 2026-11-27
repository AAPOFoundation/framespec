// PRELIMINARY. Every beam stretch of the frame (lib/prelim.mjs: purlins, rafters, rings, flat ribs; chosen by geometry, not by
// role) under a uniform load on its measured tributary width: a span between two held points deflects 5 w L^4 / (384 E I)
// against L / ratio; a cantilever of length a deflects w a^4 / (8 E I) at its tip against 2a / ratio (a cantilever is judged
// on twice its length). A member's figure is its worst stretch. Loads and the ratio are unverified parameters. Not a code check.
import { blend, label, ramp } from '../../lib/api.mjs';
import { archEnds, archEndsShort, beams, worstPerMember } from '../../lib/prelim.mjs';
export default { id: 'prelim-purlin-deflection', preliminary: true, run(d, ctx) {
  const E = ctx.lim('steel.e_mpa'), limit = ctx.lim('prelim.deflection_span_ratio'), hardRatio = ctx.params.footed_hard_ratio;
  const assessment = beams(d, ctx);
  const row = b => { const L = b.length * 1000, deflection = b.arch ? b.deflection : b.kind === 'span' ? 5 * b.w * L ** 4 / (384 * E * b.ix) : b.w * L ** 4 / (8 * E * b.ix), allowed = b.arch ? b.allowed : (b.kind === 'span' ? L : 2 * L) / limit;
    return { id: b.id, kind: b.kind, span: b.length, ratio: deflection / allowed, deflection, allowed, arch: !!b.arch, ...(b.arch ? { ends_text: archEnds(b), ends_short: archEndsShort(b) } : {}), landing: b.landing ?? 0, footed: !!b.arch && b.kind === 'span' && (!b.landing || !!b.one_way) && b.ends.every(e => e === 'support'), ...(b.one_way ? { one_way: true } : {}) }; };
  // fs-judge33 (review s20 finding 1): every arch stretch is read by an in-plane analysis of the stretch (lib/prelim.mjs beams,
  // lib/inplane.mjs), in place of fs-judge31's near-straight parts. As the parts were, the arch rows are an added reading: they may
  // lower the row, never raise it (the score is the lower of the blend over the beam stretches alone and the blend with the arch
  // rows too, so an arch that passes adds no passing row to dilute a failing beam); `beams` counts the beam stretches' rows and
  // `arches_analysed` the members the arch rows are named by. On a frame with no beam stretch (every line an arch: a free patch
  // under robotic forming) the row stays n/a unless an arch is over its limit. The worst row named, when it is an arch, carries
  // the footing assumption (`ends`): pinned where it stands on a support or on a line of a lower level at that line's support
  // (fs-judge35), a roller elsewhere.
  const plain = worstPerMember(assessment.filter(b => !b.arch).map(row)), rows = worstPerMember(assessment.map(row)), parts = new Set(assessment.filter(b => b.arch).map(b => b.id)).size;
  const footed = assessment.map(row).filter(r => r.footed && r.ratio > hardRatio);
  const footedOver = new Set(footed.map(r => r.id)), oneWayOver = new Set(footed.filter(r => r.one_way).map(r => r.id));
  if (!rows.length || (!plain.length && !footedOver.size && !rows.some(r => r.ratio > 1))) return null;   // arch rows alone that pass leave the row n/a, as before
  // fs-judge35 (review s21 finding 1): an arch stretch with both feet on supports and no lines landing on it is read as the stated
  // footing condition, which review s21's fe3d tracks within 10 % (vault ribs at 1.14 to 1.31 by the judge, 1.22 to 1.43 by fe3d
  // bolted), so past its limit (ratio over the locked interim margin) the member scores 0 instead of the graded ramp, which left the row at
  // 0.4 + 0.6 (2 - r) and accepted a rib up to about 1.7 times its limit. Only these stretches: beam rows, arch stretches with a
  // roller or lower-line end, and landed arches over-read the frame (review s21: 1.25 by the judge against 0.27 by fe3d on an
  // accepted pavilion's roof line) and keep the ramp. A member with such a stretch past its limit scores 0 among the rows with the
  // arches, whichever of its stretches is its worst (`footed_over` counts them).
  // fs-judge36 (review s22 finding 1b): a landed arch is footed too when it is one-way (lib/prelim.mjs `one_way`: every line landing
  // on it spans to another footed arch, the gable ribs of a vault), since there the reading tracks
  // fe3d (review s22: 1.06 to 1.30 by the judge after fs-judge36's element merge, 1.05 to 1.34 by fe3d bolted). Landed heads over
  // cage openings and cage tops keep the ramp; `one_way_over` counts the members of this kind past their limit.
  // R62 / s22 #4: 0.88 / 0.79 = 1.114 measured under-reading; the interim margin is locked in thresholds.
  const hard = footed.reduce((a, b) => !a || b.ratio > a.ratio ? b : a, null);
  const mix = (list, arches = list === rows) => blend(list.map(r => (arches && footedOver.has(r.id) ? 0 : ramp(r.ratio, ctx.params.bad_ratio, 1))), ctx.thresholds.aggregation);
  const use = plain.length && mix(plain) <= mix(rows) ? plain : rows, worst = use.reduce((a, b) => (b.ratio > a.ratio ? b : a));   // the worst named is from the rows that set the score
  return { score: mix(use),
    evidence: { beams: plain.length, ...(parts ? { arches_analysed: parts } : {}), ...(worst.arch ? { ends: worst.ends_text } : {}), ...(worst.landing ? { landing: worst.landing } : {}), ...(footedOver.size ? { footed_over: footedOver.size } : {}), ...(oneWayOver.size ? { one_way_over: oneWayOver.size } : {}), gravity_not_assessed: assessment.not_assessed.length, over: rows.filter(r => r.ratio > 1).length, worst: label(worst.id, 80), kind: worst.kind, span_m: +worst.span.toFixed(3), deflection_mm: +worst.deflection.toFixed(1), allowed_mm: +worst.allowed.toFixed(1), preliminary: true },
    fix: hard ? `${label(hard.id)} as an arch of ${hard.span.toFixed(2)} m on pinned feet: over the interim limit of ${hardRatio} of the allowed deflection; preliminary: hold it at more points or use a deeper section` : worst.ratio > 1 ? (worst.arch ? `${label(worst.id, 40)} deflects ${worst.deflection.toFixed(0)} mm against ${worst.allowed.toFixed(0)} mm (preliminary) as an arch of ${worst.span.toFixed(2)} m ${worst.ends_short}${worst.landing ? `, ${worst.landing} lines landing` : ''}: hold it at more points or use a deeper section`
      : `${label(worst.id)} deflects ${worst.deflection.toFixed(0)} mm against ${worst.allowed.toFixed(0)} mm (preliminary) over a ${worst.kind} of ${worst.span.toFixed(2)} m${worst.landing ? `, ${worst.landing} lines landing` : ''}: shorten the span between the members that carry it or use a deeper section`) : '' };
} };
