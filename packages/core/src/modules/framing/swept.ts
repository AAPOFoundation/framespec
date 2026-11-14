import type { Member } from '../../model.ts';
import type { Dependencies, Frame, Rules, Surface } from './types.ts';
import { count, guard } from './stock.ts';
import { attach, connect, largestRadius, member, piecesOf } from './geometry.ts';

export function swept(surface: Exclude<Surface, { kind: 'patch' }>, rules: Rules, deps: Dependencies,
  mass: { rib_kg_m: number; purlin_kg_m: number }, frame: Frame, stock_m: number, sheet_width_m: number): void {
  const segments = deps.curve.segmentsOf(surface.profile), length_m = deps.curve.lengthOf(surface.profile);
  // Divide each segment independently so every profile joint has a carried line.
  let offset_m = 0;
  const { u_start, u_end } = frame.layout;
  const stations = [u_start], spacings_m: number[] = [], segment_bays: number[] = [];
  for (const [index, segment] of segments.entries()) {
    const lo = Math.max(u_start, offset_m / length_m);
    offset_m += segment.length_m;
    const hi = Math.min(u_end, index === segments.length - 1 ? 1 : offset_m / length_m);
    if (hi <= lo) { segment_bays.push(0); continue; }
    const divisions = count((hi - lo) * length_m / rules.purlin_spacing_m);
    guard(stations.length + divisions);
    segment_bays.push(divisions);
    spacings_m.push((hi - lo) * length_m / divisions);
    for (let i = 1; i <= divisions; i++) stations.push(i === divisions ? hi : lo + (hi - lo) * i / divisions);
  }
  frame.rules.purlin_spacing_m = Math.max(...spacings_m);
  if (segments.length > 1) frame.notes.push(`Purlin spacing per profile segment (m): ${spacings_m.join(', ')}; reported spacing is the largest.`);
  const point = (u: number, v: number) => deps.surface.point(surface, u, v);
  const closed = surface.kind === 'revolve' && surface.sweep_deg === 360;
  const sweep_length_m = surface.kind === 'extrude' ? surface.length_m :
    2 * Math.PI * largestRadius(segments) * surface.sweep_deg / 360;
  const requestedBays = count(sweep_length_m / rules.rib_spacing_m);
  const sheetBays = surface.kind === 'revolve' ? count(sweep_length_m / sheet_width_m) : 1;
  const minimumBays = surface.kind === 'extrude' ? 1 : closed ? 3 : count(surface.sweep_deg / 120);
  const bays = Math.max(requestedBays, minimumBays, sheetBays), ribCount = closed ? bays : bays + 1;
  guard(ribCount + stations.length * bays);
  Object.assign(frame.layout, { u_stations: stations, v_bays: bays, segment_bays });
  const role = surface.kind === 'extrude' ? 'rib' : 'rafter';
  frame.rules.rib_spacing_m = sweep_length_m / bays;
  frame.counts[role === 'rib' ? 'ribs' : 'rafters'] = ribCount;
  if (minimumBays > requestedBays) frame.notes.push(`${ribCount} rafters in ${bays} bays: the 120 degree arc minimum increased the count.`);
  if (sheetBays > requestedBays) frame.notes.push(`rib_spacing_m reduced to ${frame.rules.rib_spacing_m} m so the widest bay fits usable sheet width ${sheet_width_m} m; seams along ribs need rafters.`);

  const lines = stations.filter(u =>
    surface.kind === 'extrude' || Math.hypot(...point(u, 0).slice(0, 2)) >= 0.001);
  frame.counts.purlin_lines = lines.length;
  let foot = 0;
  if (surface.kind === 'revolve') {
    const candidates = lines.length ? lines : [0, 1];
    foot = candidates.reduce((lowest, u) => point(u, 0)[2] < point(lowest, 0)[2] ? u : lowest, candidates[0]!);
    if (!lines.length) frame.notes.push('All rings are below 1 mm radius; supports use the lowest meridian endpoint.');
  }
  const pieces = piecesOf(segments, length_m, [u_start, u_end, ...(surface.kind === 'revolve' ? [foot] : [])])
    .filter(p => p.lo >= u_start - 1e-12 && p.hi <= u_end + 1e-12);
  guard(ribCount * pieces.length + lines.length * bays);
  const ribPieces = pieces.reduce((n, p) => n + count((p.hi - p.lo) * length_m / stock_m), 0);
  const ringPieces = lines.reduce((n, u) => n + count((surface.kind === 'extrude' ? surface.length_m :
    Math.hypot(...point(u, 0).slice(0, 2)) * surface.sweep_deg * Math.PI / 180) / bays / stock_m), 0);
  guard(ribCount * ribPieces + bays * ringPieces);
  if (pieces.length > segments.length) frame.notes.push('Profile segments split at 120 degrees or at an interior support; joins are unresolved.');
  const ribs: Member[][] = [];
  for (let i = 0; i < ribCount; i++) {
    const v = i / bays;
    const rib = pieces.map((piece, j) => {
      const start = point(piece.lo, v), end = point(piece.hi, v);
      return member(`${role}-${i + 1}-${j + 1}`, role, rules.rib_section, mass.rib_kg_m,
        piece.shape === 'arc' ? { shape: 'arc', start, mid: point((piece.lo + piece.hi) / 2, v), end } : { shape: 'straight', start, end });
    });
    frame.members.push(...rib);
    rib.slice(1).forEach((m, j) => connect(frame, rib[j]!, m, m.start));
    ribs.push(rib);
    if (surface.kind === 'extrude') frame.supports.push({ at: point(0, v) }, { at: point(1, v) });
    else frame.supports.push({ at: point(foot, v) });
  }
  lines.forEach((u, row) => {
    for (let bay = 0; bay < bays; bay++) {
      const next = closed ? (bay + 1) % ribCount : bay + 1;
      // Reuse v=0 at a closed seam so its endpoints are exactly the first rafter's points.
      const start = point(u, bay / bays), end = point(u, next / bays);
      const role = surface.kind === 'extrude' ? 'purlin' : 'ring';
      const m = member(`${role}-${row + 1}-${bay + 1}`, role, rules.purlin_section, mass.purlin_kg_m,
        role === 'ring' ? { shape: 'arc', start, mid: point(u, (bay + 0.5) / bays), end } : { shape: 'straight', start, end });
      frame.members.push(m);
      attach(frame, m, start, u, ribs[bay]!, pieces);
      attach(frame, m, end, u, ribs[next]!, pieces);
    }
  });
}
