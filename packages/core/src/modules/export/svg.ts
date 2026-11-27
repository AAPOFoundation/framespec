import type { DesignDoc, Point3 } from '../../model.ts';
import { JOINT_STIFFNESS_REQUIREMENT } from '../../model.ts';
import { DEFLECTION_MARGIN } from '../../deflection-margin.ts';
import { fixed, xml } from './format.ts';
import type { File } from './format.ts';
import { memberPoints, panelOutline } from './geometry.ts';
import type { CurveApi } from './geometry.ts';
import { panelTypes } from './schedule.ts';

const limit = 400_000;
type Projection = 'plan' | 'elevation';

function drawing(doc: DesignDoc, view: Projection, curve: CurveApi): File {
  const axis = view === 'plan' ? 1 : 2, members = doc.frame.members.map(member => memberPoints(member, curve));
  let min_x_m = Infinity, min_y_m = Infinity, max_x_m = -Infinity, max_y_m = -Infinity;
  const bound = (points: Point3[]) => {
    for (const p of points) {
      min_x_m = Math.min(min_x_m, p[0]); max_x_m = Math.max(max_x_m, p[0]);
      min_y_m = Math.min(min_y_m, p[axis]); max_y_m = Math.max(max_y_m, p[axis]);
    }
  };
  members.forEach(bound);
  for (const panel of doc.panels.items) bound(panelOutline(panel));
  if (!Number.isFinite(min_x_m)) { min_x_m = 0; min_y_m = 0; max_x_m = 1; max_y_m = 1; }
  const span_x_m = max_x_m - min_x_m || 1, span_y_m = max_y_m - min_y_m || span_x_m / 3;
  const scale = 920 / span_x_m, drawingHeight = span_y_m * scale;
  const noticeLines = doc.notice.replaceAll('\r', '').split('\n').flatMap(line => line.match(/.{1,140}(?:\s|$)|\S{1,140}/g) ?? ['']);
  noticeLines.push(JOINT_STIFFNESS_REQUIREMENT, DEFLECTION_MARGIN);
  const height = drawingHeight + 146 + (noticeLines.length - 1) * 16;
  const points = (path: Point3[]) => path.map(p =>
    `${fixed(40 + (p[0] - min_x_m) * scale, 1)},${fixed(60 + (max_y_m - p[axis]) * scale, 1)}`).join(' ');
  const memberText = members.map(path => `    <polyline points="${points(path)}"/>`).join('\n');
  const target_m = span_x_m / 5, power_m = 10 ** Math.floor(Math.log10(target_m));
  const scale_m = [5, 2, 1].find(value => value * power_m <= target_m)! * power_m;
  const scaleText = fixed(scale_m, Math.max(0, Math.min(12, 1 - Math.floor(Math.log10(scale_m)))));
  const bar_y = 60 + drawingHeight + 26, bar_end = 40 + scale_m * scale;
  const render = (panels: string, thinned: boolean): string => [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${fixed(height, 1)}" viewBox="0 0 1000 ${fixed(height, 1)}">`,
    `  <title>${xml(doc.id)} — ${view} — spec_hash: ${xml(doc.spec_hash ?? "unavailable")}</title>`,
    `  <desc>Preliminary drawing. Projection: x-${view === 'plan' ? 'y' : 'z'}; coordinates in metres.` +
      (thinned ? ' Panel outlines thinned to one representative per type to meet the byte limit.' : '') + '</desc>',
    '  <rect width="100%" height="100%" fill="white"/>',
    `  <text x="40" y="30" font-family="sans-serif" font-size="20">${xml(doc.id)} — ${view}</text>`,
    '  <g data-kind="panels" fill="none" stroke="#b8c3cf" stroke-width="0.8" stroke-linejoin="round">',
    panels,
    '  </g>',
    '  <g data-kind="members" fill="none" stroke="#263644" stroke-width="1.6" stroke-linejoin="round">',
    memberText,
    '  </g>',
    `  <path data-scale-m="${scaleText}" d="M40.0 ${fixed(bar_y, 1)} H${fixed(bar_end, 1)}` +
      ` M40.0 ${fixed(bar_y - 4, 1)} V${fixed(bar_y + 4, 1)}` +
      ` M${fixed(bar_end, 1)} ${fixed(bar_y - 4, 1)} V${fixed(bar_y + 4, 1)}" fill="none" stroke="#263644"/>`,
    `  <text x="40" y="${fixed(bar_y + 18, 1)}" font-family="sans-serif" font-size="12">${scaleText} m</text>`,
    ...noticeLines.map((line, i) => `  <text x="40" y="${fixed(bar_y + 42 + i * 16, 1)}"` +
      ` font-family="sans-serif" font-size="12">${xml(line.trim())}</text>`),
    '</svg>', '',
  ].join('\n');
  const panelText = (outlines: Iterable<Point3[]>): string => {
    const lines: string[] = [];
    let bytes = 0;
    for (const outline of outlines) {
      const line = `    <polygon points="${points(outline)}"/>`;
      lines.push(line); bytes += Buffer.byteLength(line) + 1;
      if (bytes >= limit) break;
    }
    return lines.join('\n');
  };
  function* outlines() { for (const panel of doc.panels.items) yield panelOutline(panel); }
  let text = render(panelText(outlines()), false);
  if (Buffer.byteLength(text) >= limit) {
    text = render(panelText([...panelTypes(doc).values()].map(panels => panelOutline(panels[0]!))), true);
  }
  // Never silently remove member geometry or emit an over-budget drawing.
  if (Buffer.byteLength(text) >= limit) throw new Error(`export.format: SVG exceeds limit 400000 bytes even with panel outlines thinned to types; use json or schedule${doc.surface.kind === 'cage' ? '' : ', or increase frame spacings'}`);
  return { name: `${view}.svg`, text };
}

export function svg(doc: DesignDoc, curve: CurveApi): File[] {
  return [drawing(doc, 'plan', curve), drawing(doc, 'elevation', curve)];
}
