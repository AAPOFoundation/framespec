import { buildDoc, registry } from '../../core/src/design.ts';
import type { DesignDoc, Spec } from '../../core/src/model.ts';
import { runCheck } from '../../../judge/lib/api.mjs';
import { designChecks } from '../../../judge/lib/score.mjs';
import { CAGE_REMEDY_S } from '../../core/src/budget.ts';
import { criticalOf, REMEDY_REAL_OVER_ESTIMATE, seconds } from './clash.ts';
import { context } from './context.ts';
import { candidateScore, remedyScore, samePanelInputs, scored, solveSeconds } from './scoring.ts';
// The lever for a purlin row that deflects or bends too far (split from levers.ts by the size rule, fs-fix30); levers.ts re-exports purlinLever and PURLIN_ROWS.
/** What the levers found, by design and row: kept for the design (a design_score after a panels_set reads it again), at most 16. */
export const levers = new Map<string, string | null>();
/**
 * The lever for a cage's preliminary purlin rows (fs-fix27, three live pilots of the pavilion with a large entrance: 0.702, 0.704, 0.699). `supports: perimeter` holds every node of the boundary loop that holds
 * the lowest boundary point; where an opening reaches the ground that loop runs up its jambs and along its head (46 supports up to 3 m on the 6 x 4 x 3 m box with `y0-*` removed), so a purlin that ends at a jamb is a
 * supported line (judge/lib/frame.mjs: level 0) held at its two ends only, and the grounded ribs it crosses, level 0 too, do not hold it: one span of 12.9 m round the walls. The candidates are `supports: low`
 * (perimeter only), then the lightest catalogue section whose second moment and modulus meet the worst stretch's deflection and stress ratios (self-weight left out, so it is a screen, not a claim). Each is built from
 * the design's own inputs and scored by the judge's whole suite: with panels it is named only when the card is accepted, with its total; a frame alone has no total, so there it is named when the purlin rows read 1
 * and no critical row that read above 0 falls to 0. fs-fix28: the judge reads a cage's roof lines as simple spans (heads are beams), so a supports candidate that leaves a purlin row below 1 is
 * followed by the same supports with the section its own ratios call for.
 * A candidate is read by the two purlin rows first and scored by the whole suite only when they leave its total a chance (no critical row under (accept - floor) / (1 - floor)); 195306 takes 6 to 8 s.
 * The builds are held to the call's time by the estimate of budget.ts (clash.ts `seconds`), and the answer is kept for the design.
 */
export const PURLIN_ROWS = ['prelim-purlin-deflection', 'prelim-purlin-bending'];
export async function purlinLever(doc: DesignDoc, card: any): Promise<string | null> {
  const spec = (doc as DesignDoc & { spec?: Spec }).spec, failing = card.rows.filter((r: any) => PURLIN_ROWS.includes(r.id) && r.status === 'ok' && r.score < 1);
  // fs-fix30 (review s21 va4, fr10): the same search answers an arch's rib (extrude, revolve) and a patch's purlins; a patch also tries `supports perimeter`, which the judge reads as holding the thrust at its feet
  const kind = doc.surface.kind, grid = kind === 'patch', arch = kind === 'extrude' || kind === 'revolve';
  if (!(kind === 'cage' || grid || arch) || !spec?.frame || !failing.length) return null;
  // A frame whose member-clearance reads below 1 has the clash search of clash.ts in the same call (up to CAGE_REMEDY_S), and the supports candidate leaves that row
  // as it reads; a design it holds at 0 is not accepted (the 6.5 x 4.5 x 3.5 m box at divisions [4,3,2], the opening full height: supports low judged 0.5283, limited by member-clearance), so the judge's advice stands.
  if (card.rows.some((r: any) => r.id === 'member-clearance' && r.status === 'ok' && r.score < 1)) return null;
  const key = `${doc.spec_hash}:${doc.profile}:purlin`;
  if (levers.has(key)) return levers.get(key)!;
  const reg = await registry(), catalog = reg.get('catalog').api!, ctx = context(doc.profile!), critical = criticalOf(ctx), panels = doc.panels.items.length > 0, frame = spec.frame as Spec['frame'] & Record<string, unknown>;
  const options: { what: string; frame: object; from?: string }[] = [];
  if (kind === 'cage' && frame.supports === 'perimeter') options.push({ what: 'supports low', frame: { supports: 'low' } });
  if (grid && frame.supports !== 'perimeter') options.push({ what: 'supports perimeter', frame: { supports: 'perimeter' } });
  // the section of the worst stretch, by the role of its member, and the ratios its rows read (on the card given: the design's own, or a candidate's, where supports low leaves the stretch too long for its section)
  const deeperFor = (d: DesignDoc, rows: any[]) => {
    const failed = rows.filter((r: any) => PURLIN_ROWS.includes(r.id) && r.status === 'ok' && r.score < 1).sort((a: any, b: any) => a.score - b.score)[0];
    const member = failed && d.frame.members.find(m => m.id === failed.evidence?.worst), now = member && catalog.section(member.section);
    if (!member || !now) return null;
    const ratio = (id: string, a: string, b: string) => { const e = rows.find((r: any) => r.id === id && r.status === 'ok')?.evidence; return e && e[b] > 0 ? Math.max(1, e[a] / e[b]) : 1; };
    const ix = now.ix_mm4 * ratio('prelim-purlin-deflection', 'deflection_mm', 'allowed_mm'), zx = now.zx_mm3 * ratio('prelim-purlin-bending', 'stress_mpa', 'allowed_mpa');
    const deeper = catalog.sections().filter((s: any) => s.ix_mm4 >= ix && s.zx_mm3 >= zx).sort((a: any, b: any) => a.mass_kg_m - b.mass_kg_m || a.name.localeCompare(b.name))[0];
    return deeper ? { field: member.role === 'rib' ? 'rib_section' : 'purlin_section', to: deeper.name as string, from: member.section as string, deeper_than_now: deeper.ix_mm4 > now.ix_mm4 } : null;
  };
  const section = deeperFor(doc, card.rows);
  if (section) options.push({ what: `${section.field} ${section.to} in place of ${section.from}`, frame: { [section.field]: section.to } });
  // A deeper-section option is queued once: each option changes one field of the design's own frame, so a worst member that is a rib in one candidate and a purlin in the next named the same two options for ever.
  const queued = new Set(options.map(o => JSON.stringify(o.frame)));
  const follow = (option: { what: string; frame: object; from?: string }, deeper: { field: string; to: string }, was?: string) => {
    const frameOf = { supports: 'low', [deeper.field]: deeper.to }, key = JSON.stringify(frameOf);
    if (queued.has(key)) return;
    queued.add(key);
    options.splice(options.indexOf(option) + 1, 0, { what: `supports low with ${deeper.field} ${deeper.to} in place of ${was}`, frame: frameOf, from: was });
  };
  const chs = (d: DesignDoc) => d.frame.members.every(m => catalog.section(m.section)?.od_mm !== undefined);
  const factor = (d: DesignDoc) => REMEDY_REAL_OVER_ESTIMATE[chs(d) ? 'chs' : 'other'];
  const beam = panels ? await candidateScore(doc) : card;
  let retained_s = solveSeconds(doc);
  let spent = factor(doc) * (seconds(doc, reg) ?? 0), stopped = false;
  const named: string[] = [], left: string[] = [];
  // A total can reach the bar only when no critical row is under (accept - critical_floor) / (1 - critical_floor) (aggregate: total = mean x (floor + (1 - floor) x the lowest critical row), mean at most 1), so a candidate whose
  // purlin rows are read first (two rows, no panels needed) is scored by the whole suite only when they leave it a chance: with a frame alone it is named when they read 1. A candidate that fails there is not charged.
  const design = (ctx.thresholds as any).suites.design, reach = (design.accept - (design.critical_floor ?? 1)) / (1 - (design.critical_floor ?? 1));
  const purlinChecks = (await designChecks()).filter((c: any) => PURLIN_ROWS.includes(c.id));
  for (const option of options) {
    if (!(kind === 'cage') && named.length) break; // a patch or an arch is scored in full for each candidate: the first that is accepted is named
    try {
      const made = buildDoc({ ...spec, frame: { ...frame, ...option.frame } } as Spec, reg);
      const reuse = panels && samePanelInputs(doc, made), cost = factor(made) * (seconds(made, reg, reuse ? 0 : made.panels.items.length) ?? 0);
      // Reserve the retained solve before even the direct beam-only candidate screens.
      if (retained_s + spent > CAGE_REMEDY_S) { stopped = true; break; }
      const read: any[] = []; for (const check of purlinChecks) { const result = await runCheck(check, made, ctx); read.push({ ...result, id: check.id }); }
      const low = read.filter(r => r.status === 'ok' && r.score < 1), hopeless = panels && low.some(r => critical.has(r.id) && r.score < reach - 1e-9);
      if (low.length && (!panels || hopeless)) {
        // supports low alone leaves the worst stretch too long for its section (fs-fix28: heads are beams, so a cage's roof lines read as simple spans): the same change with the section its own ratios call for is tried next
        const deeper = (option.frame as { supports?: string }).supports === 'low' ? deeperFor(made, read) : null, was = option.from ?? deeper?.from;
        if (deeper?.deeper_than_now) follow(option, deeper, was);
        left.push(`${option.what}: ${panels ? `${low.map(r => `${r.id} ${Number(r.score.toFixed(4))}`).join(' and ')}, too low for any total to reach the bar` : `${low.map(r => r.id).join(' and ')} still below 1`}`);
        continue;
      }
      if (retained_s + spent + cost > CAGE_REMEDY_S) { stopped = true; break; }
      spent += cost;
      const got = reuse ? await remedyScore(made, doc, beam) : await candidateScore(made), row = (id: string) => got.rows.find((r: any) => r.id === id);
      if (panels) {
        if (got.accepted) {
          // Only a remedy selected by the native screen receives a retained reading.
          // Reserve its cold work once before solving and printing the total the agent will reach.
          const remedy_s = solveSeconds(made);
          if (retained_s + remedy_s + spent > CAGE_REMEDY_S) { stopped = true; break; }
          retained_s += remedy_s;
          const retained = await scored(made);
          named.push(`frame_set ${option.what} (judged ${retained.total}, accepted${retained.limited_by ? `, limited by ${retained.limited_by}` : ''})`);
        }
        else {
          left.push(`${option.what}: judged ${got.total}, limited by ${got.limited_by}`);
          const deeper = (option.frame as { supports?: string }).supports === 'low' ? deeperFor(made, got.rows) : null, was = option.from ?? deeper?.from;
          if (deeper?.deeper_than_now) follow(option, deeper, was);
        }
      } else {
        const fell = card.rows.filter((r: any) => critical.has(r.id) && r.status === 'ok' && r.score > 1e-9 && row(r.id)?.status === 'ok' && row(r.id).score <= 1e-9).map((r: any) => r.id);
        if (!fell.length) named.push(`frame_set ${option.what}`);
        else left.push(`${option.what}: ${fell.join(', ')} falls to 0`);
      }
    } catch { /* a change the frame refuses is not a candidate */ }
  }
  const z = doc.frame.supports.map(s => s.at[2]), high = z.length ? Math.max(...z) - Math.min(...z) : 0;
  const opening = ((doc.surface as { remove?: string[] }).remove ?? []).some(r => r !== 'bottom-*');
  const why = frame.supports === 'perimeter' && opening && high > 0.05 ? `: supports perimeter holds every node of the boundary loop, the opening's jambs and head included `
    + `(up to ${Number(high.toFixed(2))} m above the lowest support), so a purlin that ends there is held at its ends only and rests on no rib` : '';
  const engineer = why || named.some(n => n.startsWith('frame_set supports perimeter')) ? '; keep perimeter only where those edges are physically supported' : '';
  let text: string | null = null;
  const frameOnly = ' (frame only, no panels laid: the purlin rows read 1 and no critical row falls to 0; panels_set gives the total)';
  if (named.length) text = `${why}. Built from the design's own inputs and judged again${panels ? '' : frameOnly}: ${named.join('; ')}${engineer}`;
  else if (left.length || stopped) {
    const tried = left.length ? `built and judged again, none is ${panels ? 'accepted' : 'clear'} (${left.join('; ')})` : 'no change could be judged again in the time of the call';
    text = `${why}${why ? '; ' : ': '}${tried}, so none is named: shorten the span between the members that carry it or use a deeper section${engineer}`;
  }
  levers.set(key, text);
  while (levers.size > 16) levers.delete(levers.keys().next().value!);
  return text;
}
