import type { DesignDoc, Panel, Point3, CurveProfile } from '../../model.ts';
import type { CurveApi } from './geometry.ts';
import { panelOutline } from './geometry.ts';

type Arc = { type: string; a: number[]; b: number[]; centre?: number[]; radius_m?: number; sweep_rad?: number };
export type PreviewCurve = CurveApi & { segmentsOf(profile: CurveProfile): Arc[] };
export type Mesh = { points: Point3[]; columns: number };
const turn = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Forming grids are authoritative. Rolled sheets use their stored radius and boundary corners,
 * with the source profile selecting the side of an extruded circular arc. No design is rebuilt.
 */
export function panelMesh(panel: Panel, doc: DesignDoc, curve: PreviewCurve): Mesh {
  if (panel.kind === 'double') return { points: panel.grid.flat(), columns: panel.grid[0]?.length ?? 0 };
  if (panel.kind === 'flat') return { points: panelOutline(panel), columns: 0 };
  const c = panel.corners;
  if (panel.kind === 'cylinder' && panel.arc_mid) {
    const middle = panel.arc_mid;
    const chord = c[1]!.map((x, i) => x - c[0]![i]!), length = Math.hypot(...chord);
    const axis = chord.map(x => x / length), mid = c[0]!.map((x, i) => (x + c[1]![i]!) / 2);
    const delta = middle.map((x, i) => x - mid[i]!), projection = delta.reduce((n, x, i) => n + x * axis[i]!, 0);
    const perpendicular = delta.map((x, i) => x - projection * axis[i]!), norm = Math.hypot(...perpendicular);
    const outward = perpendicular.map(x => x / norm), offset = Math.sqrt(Math.max(0, panel.radius_m ** 2 - length ** 2 / 4));
    const centre = mid.map((x, i) => x - outward[i]! * offset), half = Math.asin(Math.min(1, length / (2 * panel.radius_m)));
    const count = Math.max(2, Math.ceil(2 * half / (Math.PI / 64))), points: Point3[] = [];
    for (let i = 0; i <= count; i++) {
      const angle = -half + 2 * half * i / count;
      const p = (i === 0 ? c[0] : i === count ? c[1] : centre.map((x, k) => x + panel.radius_m *
        (axis[k]! * Math.sin(angle) + outward[k]! * Math.cos(angle)))) as Point3;
      points.push(p, p.map((x, k) => x + c[3]![k]! - c[0]![k]!) as Point3);
    }
    return { points, columns: 2 };
  }
  if (doc.surface.kind === 'extrude' && panel.kind === 'cylinder') {
    const a = c[0]!, b = c[1]!;
    const segment = curve.segmentsOf(doc.surface.profile).filter(s => s.type === 'arc').sort((s, t) => {
      const error = (g: Arc) => Math.abs(Math.hypot(a[0] - g.centre![0]!, a[2] - g.centre![1]!) - g.radius_m!) +
        Math.abs(Math.hypot(b[0] - g.centre![0]!, b[2] - g.centre![1]!) - g.radius_m!);
      return error(s) - error(t);
    })[0];
    if (!segment) throw new Error('export.preview: cylindrical panel has no profile arc');
    const [x, z] = segment.centre!, start = Math.atan2(a[2] - z!, a[0] - x!);
    let sweep = turn(Math.atan2(b[2] - z!, b[0] - x!) - start);
    if (sweep * segment.sweep_rad! < -1e-10) sweep += Math.sign(segment.sweep_rad!) * 2 * Math.PI;
    const count = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 64)));
    const points: Point3[] = [];
    for (let i = 0; i <= count; i++) {
      const angle = start + sweep * i / count;
      const p: Point3 = i === 0 ? a : i === count ? b :
        [x! + panel.radius_m * Math.cos(angle), a[1], z! + panel.radius_m * Math.sin(angle)];
      points.push(p, [p[0], c[3]![1], p[2]]);
    }
    return { points, columns: 2 };
  }
  if (doc.surface.kind === 'revolve') {
    const start = Math.atan2(c[0]![1], c[0]![0]);
    let sweep = turn(Math.atan2(c[1]![1], c[1]![0]) - start);
    if (sweep < -1e-10) sweep += 2 * Math.PI;
    const count = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 64))), points: Point3[] = [];
    for (let i = 0; i <= count; i++) for (const [a, b] of [[c[0]!, c[1]!], [c[3]!, c[2]!]]) {
      const radius_m = Math.hypot(a[0], a[1]), angle = start + sweep * i / count;
      points.push(i === 0 ? a : i === count ? b : [radius_m * Math.cos(angle), radius_m * Math.sin(angle), a[2]]);
    }
    return { points, columns: 2 };
  }
  // Hand documents without a matching ruled surface retain their actual boundary geometry.
  return { points: c, columns: 0 };
}
