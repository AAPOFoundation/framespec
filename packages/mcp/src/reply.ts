import type { DesignDoc } from '../../core/src/model.ts';

/** Shorten repeated advice without changing the measured facts or the remedy. */
export function conciseFix(text: string | undefined): string | undefined {
  return text
    ?.replace('complete these parts of the design document: ', 'complete: ')
    .replace(/(\d+(?:\.\d+)?) % of the skin needs double-curved forming; developable strips over the same surface would cut that cost/, '$1% double-curved; use developable strips')
    .replace(/(\d+) distinct members among (\d+); even spacing and a repeated profile make more of them identical/, '$1/$2 member types; repeat profile/spacing')
    .replace(/(\d+) distinct patterns among (\d+) panels; align panels to an even grid so more of them repeat/, '$1/$2 panel types; use an even grid')
    .replace(/: no change could be judged again in the time of the call, so none is named: shorten the span between the members that carry it or use a deeper section/, '; untested fix: shorten supported span or deepen section')
    .replace(/: built and judged again, none is (?:accepted|clear) \(.*\), so none is named: shorten the span between the members that carry it or use a deeper section/,
      '; trials failed; shorten span/deepen section')
    .replace(/ \(preliminary\) as an arch of [\d.]+ m on pinned feet \(footings hold its thrust\); trials failed/,
      '; trials failed')
    .replace(/ \(preliminary\) as an arch of ([\d.]+) m with a roller end \(no thrust\); untested fix: shorten supported span or deepen section/,
      '; arch $1 m, roller/no thrust; shorten span/deepen section (untested)')
    .replace(/(\d+) connections have no type; connection design is outside the MVP/, '$1 untyped joints; engineer to design')
    .replace(/([\d.]+) kg of steel per m2 of skin; the band starts at (\d+): widen spacings or use lighter sections where the preliminary checks allow/, '$1 kg/m2 steel (band $2); widen/lighten; recheck structure');
}

/** Repeated weights and per-row preliminary labels live in the diagnostic page. */
export const checkRows = (rows: any[]) => rows.map(({ weight: _weight, preliminary: _preliminary, ...row }) => ({ ...row,
  ...(row.fix ? { fix: conciseFix(row.fix) } : {}) }));
export const architectureSummary = (card: any) => ({ total: card.total, accepted: card.accepted, limited_by: card.limited_by,
  ...(card.rows.some((r: any) => r.score !== null && r.score < 1) ? { rows: checkRows(card.rows.filter((r: any) => r.score !== null && r.score < 1)) } : {}) });

/** The recipe needs the tightest location; the other diagnostic samples are paged by design_describe. */
export function cageMeasurements(doc: DesignDoc) {
  const m = doc.measurements as any;
  return { bounds_m: m.bounds_m, area_m2: m.area_m2, volume_m3: m.volume_m3, closed: m.closed, openings: m.openings, handles: m.handles,
    opening_loops: m.opening_loops, faces: { count: m.faces.count, added: m.faces.added, removed: m.faces.removed },
    min_radius_m: m.min_radius_m, max_radius_m: m.max_radius_m,
    irregular: { count: m.irregular.count, by_edges: m.irregular.by_edges,
      tightest: m.irregular.tightest.slice(0, 1).map((v: any) => ({ vertex: v.vertex, at_m: v.at_m })) } };
}

/** Each page has a bounded envelope as well as a row count. Never truncate an individual value. */
export function page(base: object, all: object[], offset = 0, limit = 20) {
  const rows: object[] = [];
  const reply = () => ({ ...base, rows, total: all.length, next_offset: offset + rows.length < all.length ? offset + rows.length : null });
  for (const row of all.slice(offset, offset + limit)) {
    rows.push(row);
    if (rows.length > 1 && Buffer.byteLength(JSON.stringify(reply())) > 2400) { rows.pop(); break; }
  }
  return reply();
}
