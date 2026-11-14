import type { ControlPoint, CurveApi, Patch, Profile, Surface } from './types.ts';
import { extrema, fault } from './math.ts';
import { patchHasArea } from './patch.ts';

function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fault(path, 'missing object', 'use an object with named fields');
  return value as Record<string, unknown>;
}
function finite(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fault(path, 'not a finite number', 'use a finite number such as 0');
  return value;
}
function positive(value: unknown, path: string): number {
  const n = finite(value, path);
  if (n <= 0) fault(path, 'not positive', 'use a value > 0');
  return n;
}
function coordinate(value: unknown, path: string): number {
  const n = finite(value, path);
  if (Math.abs(n) > 1e6) fault(path, 'coordinate exceeds 1e6 m', 'use metre coordinates within [-1e6, 1e6]');
  return n;
}
function dimension(value: unknown, path: string): number {
  return coordinate(positive(value, path), path);
}
function grid(value: unknown, path: string): unknown[][] {
  if (!Array.isArray(value)) fault(path, 'missing grid', 'use at least 4 x 4 points');
  const columns = Array.isArray(value[0]) ? value[0].length : 0;
  if (value.length < 4 || columns < 4) fault(path, `${value.length} x ${columns} points`, 'a patch needs at least 4 x 4');
  if (!value.every(row => Array.isArray(row) && row.length === columns)) fault(path, 'ragged grid', 'use equal row lengths >= 4');
  return value;
}
function patch(input: Record<string, unknown>): Patch {
  if (input.control !== undefined) {
    if (input.heights_m !== undefined || input.size_m !== undefined) fault('control', 'ambiguous patch', 'use control or size_m with heights_m');
    const control = grid(input.control, 'control').map((row, i) => row.map((value, j): ControlPoint => {
      const path = `control[${i}][${j}]`;
      if (!Array.isArray(value) || (value.length !== 3 && value.length !== 4)) {
        fault(path, 'invalid control point', 'use [x, y, z] or [x, y, z, w]');
      }
      const xyz: [number, number, number] = [coordinate(value[0], `${path}.x`), coordinate(value[1], `${path}.y`), coordinate(value[2], `${path}.z`)];
      return value.length === 3 ? xyz : [...xyz, positive(value[3], `${path}.w`)];
    }));
    return { kind: 'patch', control };
  }
  const heights = grid(input.heights_m, 'heights_m');
  if (!Array.isArray(input.size_m) || input.size_m.length !== 2) fault('size_m', 'missing dimensions', 'use [sx, sy] with sx, sy > 0');
  const sx_m = dimension(input.size_m[0], 'size_m[0]'), sy_m = dimension(input.size_m[1], 'size_m[1]');
  return { kind: 'patch', control: heights.map((row, i) => row.map((height, j) => [
    sx_m * (i / (heights.length - 1) - 0.5), sy_m * (j / (row.length - 1) - 0.5), coordinate(height, `heights_m[${i}][${j}]`),
  ])) };
}
function arch(input: unknown, curve: CurveApi): Profile {
  const a = record(input, 'arch'), span_m = dimension(a.span_m, 'arch.span_m'), rise_m = dimension(a.rise_m, 'arch.rise_m');
  if (rise_m > span_m / 2) {
    fault('arch.rise_m', `${rise_m} m is above half the ${span_m} m span`, `use rise_m <= ${span_m / 2}`);
  }
  if (a.haunch_radius_m === undefined) return curve.segmental(span_m, rise_m);
  const r_m = positive(a.haunch_radius_m, 'arch.haunch_radius_m');
  if (rise_m >= span_m / 2) fault('arch.rise_m', 'three-centred rise reaches half the span', `use rise_m < ${span_m / 2}`);
  if (r_m >= rise_m) fault('arch.haunch_radius_m', 'haunch reaches the rise', `use 0 < haunch_radius_m < ${rise_m}`);
  return curve.threeCentred(span_m, rise_m, r_m);
}
function profile(input: unknown, curve: CurveApi): Profile {
  // Let the geometry module validate arcs; translate its diagnostic into this API's namespace.
  const p = input as Profile;
  try { curve.lengthOf(p); } catch (error) {
    const message = error instanceof Error ? error.message : 'invalid profile; use { start, segments }';
    throw new Error(message.startsWith('curve.') ? message.replace(/^curve\./, 'surface.') : `surface.profile: ${message}`);
  }
  return { start: [...p.start], segments: p.segments.map(seg => ({ to: [...seg.to],
    ...(seg.radius_m === undefined ? {} : { radius_m: seg.radius_m, bulge: seg.bulge ?? 'left' }),
  })) };
}
function checkRadii(p: Profile, curve: CurveApi): void {
  let max_m = 0;
  for (const seg of curve.segmentsOf(p)) {
    const xs_m = [seg.a[0], seg.b[0]];
    if (seg.type === 'arc') for (const t of extrema(seg.start_rad, seg.sweep_rad)) {
      if (t > 0 && t < 1) xs_m.push(seg.centre[0] + seg.radius_m * Math.cos(seg.start_rad + t * seg.sweep_rad));
    }
    if (Math.min(...xs_m) < 0) fault('profile', 'revolve crosses the axis', 'use profile x >= 0 along every segment');
    max_m = Math.max(max_m, ...xs_m);
  }
  if (max_m === 0) fault('profile', 'revolve lies on the axis', 'use at least one profile x > 0');
}

export function normalise(input: unknown, curve: CurveApi): Surface {
  const s = record(input, 'kind');
  if (s.kind === 'patch' || s.kind === 'formfind') {
    const p = patch(s);
    if (!patchHasArea(p)) {
      const coincident: string[] = [];
      for (let i = 0; i < p.control.length; i++) for (let j = 0; j < i; j++) {
        if (p.control[i]!.every((c, k) => c.slice(0, 3).every((x, d) => x === p.control[j]![k]![d]))) {
          coincident.push(`${j}=${i}`); break;
        }
      }
      fault('control', `zero-area net; coincident rows (0-based): ${coincident.join(', ') || 'none'}`,
        'use a net spanning a nonzero area; collapsed boundary rows are allowed');
    }
    return p;
  }
  if (s.kind !== 'extrude' && s.kind !== 'revolve') fault('kind', 'unknown surface kind', 'use extrude, revolve or patch');
  if (s.arch !== undefined && (s.kind !== 'extrude' || s.profile !== undefined)) {
    fault('arch', 'arch shorthand needs an extrusion without profile', 'use kind: extrude with arch, or supply profile');
  }
  let p: Profile;
  try { p = s.arch === undefined ? profile(s.profile, curve) : profile(arch(s.arch, curve), curve); } catch (error) {
    if (error instanceof Error && error.message.startsWith('curve.')) throw new Error(error.message.replace(/^curve\./, 'surface.'));
    throw error;
  }
  if (s.kind === 'extrude') return { kind: 'extrude', profile: p, length_m: dimension(s.length_m, 'length_m') };
  const sweep_deg = s.sweep_deg === undefined ? 360 : positive(s.sweep_deg, 'sweep_deg');
  if (sweep_deg > 360) fault('sweep_deg', 'more than one revolution', 'use 0 < sweep_deg <= 360');
  checkRadii(p, curve);
  return { kind: 'revolve', profile: p, sweep_deg };
}
