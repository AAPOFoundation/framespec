import type { Brief } from '../../core/src/model.ts';
import { designs, openDesign } from './store.ts';

function summary(brief: Brief): string {
  const fields: string[] = [];
  for (const key of ['use', 'area_m2', 'headroom_m', 'height_max_m'] as const)
    if (brief[key] !== undefined) fields.push(`${key}:${brief[key]}`);
  if (brief.plan_m) fields.push(`plan_m:[${brief.plan_m.join(',')}]`);
  if (brief.diameter_m !== undefined) fields.push(`diameter_m:${brief.diameter_m}`);
  if (brief.form) fields.push(`form:[${brief.form.join(',')}]`);
  if (brief.openings) fields.push(`openings:[${brief.openings.map(o => {
    const sizes = (['width_m', 'height_m', 'sill_m'] as const).filter(key => o[key] !== undefined).map(key => `${key}:${o[key]}`);
    return [o.id, o.side, ...sizes].join(' ');
  }).join(',')}]`);
  if (brief.site) {
    fields.push(`site:[${brief.site.size_m.join(',')}]`);
    if (brief.site.long_axis !== undefined) fields.push(`site.long_axis:${brief.site.long_axis}`);
  }
  for (const key of ['axis', 'north_deg'] as const)
    if (brief[key] !== undefined) fields.push(`${key}:${brief[key]}`);
  return `{${fields.join(',')}}`;
}

/** Stored specs have no sequence: use name order, without rebuilding, writing or reading file times. */
export function workspaceSummary(folder: string): string {
  const lines = designs(folder, 'initialize').flatMap(id => {
    try {
      const doc = openDesign(folder, 'initialize', id);
      return doc.brief ? [`Stored: ${id} ${summary(doc.brief)}`] : [];
    } catch { return []; } // One unreadable design must not prevent initialization.
  });
  if (!lines.length) return '';
  const suffix = '\n' + lines.join('\n');
  if (Buffer.byteLength(suffix) <= 300) return suffix;
  let clipped = '';
  for (const char of suffix) {
    if (Buffer.byteLength(clipped + char) > 297) break;
    clipped += char;
  }
  return clipped + '…';
}
