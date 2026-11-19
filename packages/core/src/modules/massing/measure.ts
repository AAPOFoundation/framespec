import type { Brief, Document, Get, Measured, Opening } from './types.ts';
import { bounds, compass, headroom, round } from './types.ts';
import { swept } from './swept.ts';
import { raster, skin } from './mesh.ts';
import { formValues, verdicts } from './forms.ts';
import { meshOpenings } from './openings.ts';
import { floor } from './floor.ts';
import { sky } from './sky.ts';
export function measure(doc: Document, brief: Brief, get: Get): Measured {
  const north = brief.north_deg ?? doc.north_deg ?? doc.brief_measured?.north_deg ?? 0, h = headroom(brief), s = doc.surface;
  const model = skin(doc, get, 0), geometry = north === 0 ? model : { ...model,
    triangles: model.triangles.map(t => t.map(p => compass(p, north)) as typeof t),
    samples: model.samples.map(s => ({ ...s, p: compass(s.p, north), normal: compass(s.normal, north) })) };
  const sampled = raster(geometry.triangles, h);
  const exact = s.kind === 'extrude' || s.kind === 'revolve' ? swept(s, get('curve').api, north, h) : null;
  const [lo, hi] = exact ? bounds(exact.points) : [sampled.lo, sampled.hi];
  const integrated = s.kind === 'revolve' || s.kind === 'cage' ? floor(model.triangles, h) : null;
  const footprint = integrated?.footprint ?? exact?.footprint ?? sampled.footprint, usable = integrated?.usable ?? exact?.usableArea ?? sampled.usable;
  const ew = hi[0] - lo[0], ns = hi[1] - lo[1];
  const forms = formValues(geometry, sampled, h, s.kind === 'revolve');
  forms.plan_fill = footprint / (ew * ns); forms.height_over_sqrt_footprint = hi[2] / Math.sqrt(footprint);
  // A complete toroidal meridian has a handle even when it is represented as a revolve rather than a cage.
  if (s.kind === 'revolve' && s.sweep_deg === 360 && s.profile.start.every((v, i) => Math.abs(v - s.profile.segments.at(-1)!.to[i]!) < 1e-8)) forms.handles = 1;
  if (exact && s.kind === 'extrude') forms.straight_ridge = s.length_m >= ew / 1.05 || forms.straight_ridge;
  const asked = brief.openings ?? [], all: Opening[] = [...asked];
  if (s.kind === 'extrude') for (const [side, angle] of Object.entries({ n: 0, e: 90, s: 180, w: 270 })) {
    if (Math.abs(((angle - north + 360) % 180)) < 1e-8 && !asked.some(o => o.side === side))
      all.push({ id: `unasked-${side}`, kind: 'door', side: side as Opening['side'] });
  }
  if (s.kind === 'revolve' && s.profile.segments.at(-1)!.to[0] > 0 && !asked.some(o => o.side === 'top'))
    all.push({ id: 'unasked-top', kind: 'skylight', side: 'top' });
  if (!exact) for (const side of ['n', 'e', 's', 'w'] as const) if (!asked.some(o => o.side === side))
    all.push({ id: `unasked-${side}`, kind: 'door', side });
  let openings = exact ? all.map(exact.opening) : meshOpenings(geometry.triangles, sampled, all, h);
  // An open meridian gap joins the crown hole: measure its whole skylight passage, not just an inscribed crown circle.
  if (s.kind === 'revolve' && s.sweep_deg < 360 && all.some(o => o.side === 'top')) {
    const hull = integrated!.hull.map(p => compass([p[0], p[1], 0], north).slice(0, 2) as [number, number]);
    const top = all.filter(o => o.side === 'top').map(o => sky(geometry.triangles, hull, o, h));
    openings = openings.map(o => o.side === 'top' ? top.find(t => t.id === o.id)! : o);
  }
  openings = openings.filter(o => o.pass || asked.some(a => a.id === o.id));
  let overrun = 0;
  if (brief.site) {
    const short = Math.min(...brief.site.size_m), long = Math.max(...brief.site.size_m);
    const nsFit = Math.max(0, ew - short, ns - long), ewFit = Math.max(0, ew - long, ns - short);
    overrun = brief.site.long_axis === 'ns' ? nsFit : brief.site.long_axis === 'ew' ? ewFit : Math.min(nsFit, ewFit);
  }
  const shares: Record<string, number> = {};
  for (const o of asked) {
    const w = o.width_m ?? (o.kind === 'door' ? 0.9 : o.kind === 'window' ? 1.2 : 0.6);
    const height = o.height_m ?? (o.kind === 'door' ? 2.1 : o.kind === 'window' ? 1.2 : 0.6);
    // Orthographic silhouette, measured by projection union. The swept end section is integrated analytically.
    const projection = geometry.triangles.map(t => t.map(p => o.side === 'top' ? p :
      [o.side === 'n' || o.side === 's' ? p[0] : p[1], p[2], 0]) as typeof t);
    const silhouette = exact && s.kind === 'extrude' && openings.find(x => x.id === o.id)?.pass ? exact.silhouette : raster(projection, 0, 192).footprint;
    shares[o.id] = round(w * height / silhouette);
  }
  return { north_deg: north, footprint_m2: round(footprint, 2), usable_m2: round(usable, 2), headroom_share: round(usable / footprint),
    plan_m: { ew: round(ew), ns: round(ns) }, height_m: round(hi[2]), lowest_m: round(lo[2]),
    axis: ns > 1.05 * ew ? 'ns' : ew > 1.05 * ns ? 'ew' : 'none', site_overrun_m: round(overrun), openings,
    form: verdicts(forms, brief.form ?? []), form_values: Object.fromEntries(Object.entries(forms).map(([k, v]) => [k, typeof v === 'number' ? round(v) : v])) as typeof forms,
    proportions: { rise_over_span: round(hi[2] / Math.min(ew, ns)), height_over_length: round(hi[2] / Math.max(ew, ns)), opening_wall_share: shares } };
}
