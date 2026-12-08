import type { Spec, Surface } from '../../model.ts';
import type { Brief, Document, Get, Plan } from './types.ts';
import { bearing, headroom, unmet } from './types.ts';
import { section } from './swept.ts';
import { measure } from './measure.ts';
import { fitAspect, statedVault, steering } from './steer.ts';
const norm = (d: number) => (d % 360 + 360) % 360;
const sheet = { sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01 };
const fault = (field: string, what: string): never => { throw new Error(`massing.plan.brief.${field}: ${what}`); };
export type Input = Omit<Spec, 'id'> & { north_deg: number };
/** Alternating live faces crease every shared edge of the ring's quad grid. */
const ringFolds = (remove: string[]) => Array.from({ length: 8 }, (_, a) => Array.from({ length: 8 }, (_, j) =>
  (a + j) % 2 === 0 && !remove.includes(`ring-${a}-${j}`) ? `ring-${a}-${j}` : null)).flat().filter((id): id is string => id !== null);
/** Section 8 starting witnesses selected by brief requirements, not by id or use labels. */
export function seed(b: Brief, get: Get): Input {
  const words = b.form ?? [], h = headroom(b), area = b.area_m2 ?? 24, curve = get('curve').api;
  if (words.some(w => w === 'vault' || w === 'shell') && b.openings?.some(o => o.kind === 'window' || o.kind === 'skylight'))
    fault('openings', 'vault and shell ends cannot provide punched windows or skylights; use box');
  const kind = words.includes('ring') ? 'ring' : words.includes('lantern') ? 'lantern' : words.includes('box') ? 'box' : words.includes('free') ? 'free' :
    words.includes('dome') ? 'dome' : words.includes('shell') ? 'shell' : words.includes('vault') ? 'vault' : b.diameter_m ? 'dome' :
    (b.openings ?? []).some(o => o.kind !== 'door') ? 'box' : 'vault';
  const door = b.openings?.find(o => o.side !== 'top'), low = words.includes('low'), tall = words.includes('tall');
  let north = b.north_deg ?? (door ? (door.side === 'e' || door.side === 'w' ? 90 : 0) :
    b.axis === 'ew' || b.site?.long_axis === 'ew' ? 90 : 0), surface: any;
  if (b.plan_m || b.diameter_m) {
    if (!['vault', 'shell', 'dome'].includes(kind))
      throw new Error(`brief.plan_m: sides not yet supported for ${kind}; use vault or shell, or give area_m2`);
    if (b.plan_m && kind === 'dome' || b.diameter_m && kind !== 'dome')
      fault(b.plan_m ? 'plan_m' : 'diameter_m', 'plan and form differ; use plan_m for vault or shell, diameter_m for dome');
    if (b.plan_m && b.north_deg === undefined) {
      const axis = b.axis ?? (door ? (door.side === 'e' || door.side === 'w' ? 'ew' : 'ns') : b.site?.long_axis);
      north = axis === 'ew' ? 90 : 0;
    }
  }
  let frame: Spec['frame'] = { rib_section: 'SHS100x100x5.0', purlin_section: 'SHS75x75x4.0', rib_spacing_m: 3, purlin_spacing_m: 1.2 };
  let profile = 'conventional-2026';
  if (kind === 'vault' || kind === 'shell') {
    if (b.openings?.some(o => o.side === 'top' || norm(bearing[o.side] - north) % 180 !== 0))
      fault('openings', `a ${kind}'s long sides carry no openings; use box, or put the opening at an end (north_deg also fixes the ends)`);
    if (b.plan_m) surface = { kind: 'extrude', profile: statedVault(b, get), length_m: Math.max(...b.plan_m) };
    else {
      let width = kind === 'shell' || low ? 8 : b.site && Math.min(...b.site.size_m) <= 5 ? 5 : b.height_max_m && b.height_max_m <= 3 ? 6 : 7;
      let rise = kind === 'shell' ? (low ? 2.6 : 3.6) : low ? 2.4 : width / 2;
      let p = kind === 'shell' ? curve.threeCentred(width, rise, low ? 1.2 : 1.5) : curve.segmental(width, rise);
      // Ridge sections follow the longer model dimension. A short vault needs a narrower span at the same usable area.
      for (let i = 0; kind === 'vault' && i < 16 && area / section(p, curve).width(h) <= width; i++) {
        width = low ? Math.max(2 * rise, width * 0.95) : width * 0.95;
        if (!low) rise = width / 2;
        p = curve.segmental(width, rise);
      }
      if (b.height_max_m !== undefined && rise > b.height_max_m) {
        rise = b.height_max_m;
        p = kind === 'shell' ? curve.threeCentred(width, rise, low ? 1.2 : 1.5) : curve.segmental(width, rise);
      }
      const usableWidth = section(p, curve).width(h);
      if (!(usableWidth > 0)) fault('headroom_m', `${h} m reaches the crown of the ${kind}; lower headroom or choose a taller form`);
      surface = { kind: 'extrude', profile: p, length_m: area / usableWidth };
    }
  } else if (kind === 'dome') {
    profile = 'robotic-forming';
    // An entrance needs a meridian gap; without one, close the ring that carries the crown cap.
    const sweep = door ? 330 : 360, crown = b.openings?.some(o => o.kind === 'skylight') ? 0.5 : 0;
    let R = low ? (16 + 2.6 ** 2) / (2 * 2.6) : Math.sqrt(h * h + crown * crown + area / (sweep / 360 * Math.PI));
    let rise = low ? 2.6 : R, base = low ? 4 : R, zc = rise - R;
    const height = b.height_max_m;
    if (b.diameter_m) {
      base = b.diameter_m / 2;
      if (base < h + 0.3 - 1e-9)
        throw new Error(`brief.diameter_m: a ${b.diameter_m} m dome rises ${base} m, under ${h} m headroom; lower headroom_m or widen`);
      rise = Math.min(base, height ?? Infinity); R = (base * base + rise * rise) / (2 * rise); zc = rise - R;
      if (R * R - (h - zc) ** 2 <= crown * crown)
        fault('headroom_m', `no clear width at the height cap; use height_max_m at least ${Number((h + 0.3).toFixed(2))} m, or lower headroom_m`);
    } else if (!low && height !== undefined && zc + Math.sqrt(R * R - crown * crown) > height) {
      // Solve the circle through the crown at the ceiling and the usable radius at headroom.
      // The usable annular sector has area fraction*pi*(radius_at_headroom^2 - crown^2).
      const delta = height - h;
      if (delta <= 0) fault('headroom_m', 'headroom reaches the dome crown; lower headroom or raise height_max_m');
      zc = (height + h - area / (sweep / 360 * Math.PI * delta)) / 2;
      R = Math.hypot(crown, height - zc);
      base = Math.sqrt(R * R - zc * zc);
    }
    surface = { kind: 'revolve', sweep_deg: sweep, profile: { start: [base, 0],
      segments: [{ to: [crown, zc + Math.sqrt(R * R - crown * crown)], radius_m: R, bulge: 'right' }] } };
    north = b.north_deg ?? norm((door ? bearing[door.side] : 0) + 90 + sweep / 2);
    if (b.openings?.some(o => o.side !== 'top' && norm(bearing[o.side] - north + 90 + sweep / 2) !== 0))
      fault('openings', 'the dome has one gap; use box for openings on different sides, or change north_deg');
    frame = { rib_section: 'SHS75x75x4.0', purlin_section: 'CHS88.9x4.0', rib_spacing_m: 1.2, purlin_spacing_m: 2.5 };
    if (crown === 0) {
      // Wider caps need fewer rafters at the crown, with clearance from the actual section and forming limits.
      const catalog = get('catalog').api, fabrication = get('profiles').api.get(profile);
      const rib = catalog.section(frame.rib_section), ring = catalog.section(frame.purlin_section);
      const sheetRadius_m = fabrication.limits.cladding?.min_form_radius_m?.value ?? catalog.sheet(sheet.sheet).min_roll_radius_m ?? 0.3;
      const radius_m = Math.max(sheetRadius_m, ring.depth_mm / 1000 * catalog.limit(`roll.min_radius_per_depth.${ring.family}`, fabrication));
      const width_m = (rib.od_mm ?? rib.b_mm) / 1000, turn_rad = sweep * Math.PI / 180;
      const count = Math.floor(turn_rad / (2 * Math.asin(Math.min(1, width_m / (2 * radius_m)))) + 1e-9);
      frame.rib_spacing_m = Math.max(frame.rib_spacing_m, Math.ceil(turn_rad * base / count * 100) / 100);
    }
  } else {
    profile = 'robotic-forming'; north = b.north_deg ?? 0;
    frame = { rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0', rib_spacing_m: 3, purlin_spacing_m: 1.5 };
    if (kind === 'free') {
      frame = { ...frame, rib_spacing_m: 1.2, purlin_spacing_m: 1.2, supports: 'perimeter' };
      if (door) north = b.north_deg ?? norm(bearing[door.side] - 90);
      if (door) surface = { kind: 'formfind', plan: { size_m: [8, 8] }, grid: [8, 8],
        supports: { edges: norm(bearing[door.side] - north) % 180 === 90 ? ['v0', 'v1'] : ['u0', 'u1'], corners: [] },
        q_ratio: [1, 1], edge_q_ratio: 4, rise_m: b.height_max_m ?? 3.5, load_kpa: 1 };
      else surface = { kind: 'patch', control: Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) =>
        [6.5 * i / 3, 6.5 * j / 3, Math.min(b.height_max_m ?? Infinity,
          h + (i === 0 || i === 3 || j === 0 || j === 3 ? 0.2 * i / 3 : 2.6 + 0.4 * j / 3))])) };
      if (door) frame.supports = 'low';
    } else if (kind === 'ring') {
      // The underside bridge preserves the handle but its lowest nodes lie on one chord.
      // Carry the ring around its open boundary; crease the cage into buildable planar bays.
      frame.supports = 'perimeter';
      const remove: string[] = [];
      for (let a = 0; a < 8; a++) for (let j = 4; j < 8; j++) remove.push(`ring-${a}-${j}`);
      for (const o of b.openings ?? []) if (o.side !== 'top') {
        const angle = norm(90 - bearing[o.side] + north), index = Math.floor(angle / 45) % 8;
        remove.push(`ring-${index}-0`, `ring-${(index + 7) % 8}-0`);
      }
      const tube = Math.min(b.height_max_m === undefined ? Infinity : b.height_max_m / 2, Math.max(1.9, h / 2 + 0.4));
      surface = { kind: 'cage', torus_m: [Math.max(area > 50 ? 3.8 : 3, tube + 0.5), tube], divisions: [8, 8], remove: [...new Set(remove)], crease: ringFolds(remove) };
    } else {
      let x = area <= 12 ? 4.8 : area <= 16 ? 4.8 : area <= 20 ? 6 : kind === 'lantern' && area <= 24 ? 6.5 : 7;
      let y = area <= 12 ? 3.8 : area <= 16 ? 4.8 : area <= 20 ? 4.5 : 5;
      if (!b.area_m2) { x = 7; y = 5; }
      const z = Math.min((b.height_max_m ?? Infinity) - (kind === 'lantern' ? 1.2 : 0),
        tall ? 4.6 : kind === 'lantern' ? (h >= 2.4 ? 3.2 : 3) : area <= 12 ? 3.1 : h >= 2.4 || !b.area_m2 ? 3.2 : 2.8);
      const divisions = [3, 3, 3], remove = ['bottom-*'];
      for (const o of b.openings ?? []) {
        if (o.side === 'top') { remove.push(kind === 'lantern' ? 'top-0-1' : 'top-1-1'); continue; }
        const model = norm(bearing[o.side] - north), side = ({ 0: 'y1', 90: 'x1', 180: 'y0', 270: 'x0' } as Record<number, string>)[model];
        if (!side) fault('north_deg', 'box openings need a cardinal model side; use a multiple of 90 degrees');
        if (o.kind === 'door') remove.push(`${side}-1-0`, `${side}-1-1`); else remove.push(`${side}-1-1`);
      }
      surface = { kind: 'cage', box_m: [x, y, z], divisions, remove };
      if (kind === 'lantern') surface = { ...surface, extrude: [{ faces: ['top-1-1'], by_m: 1.2, scale: 1 }],
        crease: remove.includes('top-1-1') ? ['top-1-1.e1.*'] : ['top-1-1'] };
    }
  }
  return { profile, surface, frame, panels: sheet, north_deg: north };
}
function evaluated(input: Input, get: Get): Document {
  const raw = input.surface, surface = raw.kind === 'formfind' ? get('formfind').api.build(raw, 0.005).surface :
    raw.kind === 'cage' ? { ...raw, cage: get('cage').api.cage(raw) } : get('surface').api.normalise(raw);
  return { surface, north_deg: input.north_deg };
}
/** A refused brief keeps the closest reproducible input so callers can report the failing field honestly. */
export class MassingRefusal extends Error {
  closest: Plan;
  constructor(closest: Plan) {
    super(`massing.plan.brief.${closest.unmet[0]}: the bounded ${closest.surface.kind} search cannot meet ${closest.unmet.join(', ')}; change those fields or choose another form`);
    this.name = 'MassingRefusal'; this.closest = closest;
  }
}
const finish = (candidate: Plan) => { if (candidate.unmet.length) throw new MassingRefusal(candidate); return candidate; };
const searchMeasureOptions = { requestedOpeningsOnly: true } as const;
const searchProbe = (brief: Brief, input: Input, evaluation: number, read: typeof measure) => {
  if (read !== measure || evaluation === 1 || evaluation === 6) return false;
  if (input.surface.kind === 'extrude' || input.surface.kind === 'revolve') return false;
  return (['n', 'e', 's', 'w'] as const).some(side => !brief.openings?.some(o => o.side === side));
};
const exactPlan = (input: Input, brief: Brief, get: Get, read: typeof measure, evaluations: number): Plan => {
  const m = read(evaluated(input, get), brief, get);
  return { ...input, measured: m, unmet: unmet(m, brief), evaluations };
};

/** Retain accepted proportions; only a refused existing extrusion gets one fresh-brief attempt. */
export function plan(brief: Brief, get: Get, previous?: Spec, read: typeof measure = measure): Plan {
  try { return search(brief, get, previous, read); } catch (error) {
    if (!(error instanceof MassingRefusal) || !previous?.brief || previous.surface.kind !== 'extrude' ||
      error.closest.surface.kind !== 'extrude' || JSON.stringify(previous.brief.form) !== JSON.stringify(brief.form)) throw error;
    try {
      const fresh = search(brief, get, undefined, read);
      return { ...fresh, evaluations: error.closest.evaluations + fresh.evaluations };
    } catch {
      // Neither geometry meets the same requirements; retain the original refusal and saved state.
      throw error;
    }
  }
}

/** At most six geometry evaluations, with multiplicative area correction and an opening-clearance correction. No fabricated geometry is cached as a claim. */
function search(brief: Brief, get: Get, previous?: Spec, read: typeof measure = measure): Plan {
  const start = !brief.plan_m && !brief.diameter_m && !previous?.brief?.plan_m && !previous?.brief?.diameter_m &&
    previous?.brief && previous.surface.kind === 'extrude' && JSON.stringify(previous.brief.form) === JSON.stringify(brief.form) ?
    { ...brief, headroom_m: Math.min(2.1, headroom(previous.brief)) } : brief;
  let input = steering(seed(start, get), brief, previous, get), best: Plan | undefined, bestInput: Input | undefined, bestExact = true;
  if (brief.plan_m || brief.diameter_m) {
    const measured = read(evaluated(input, get), brief, get);
    return finish({ ...input, measured, unmet: unmet(measured, brief), evaluations: 1 });
  }
  // B10's rounded starting cap misses its requested area; solve the same cap exactly before evaluating the plan.
  if (input.surface.kind === 'revolve' && brief.form?.includes('low') && brief.area_m2) {
    const h = headroom(brief), rise = 2.6, delta = rise - h;
    if (delta <= 0) fault('headroom_m', 'headroom reaches the low dome crown; lower headroom or drop low');
    const crown = Math.max(0.5, input.surface.profile.segments.at(-1)!.to[0]), fraction = input.surface.sweep_deg / 360;
    const R = (brief.area_m2 / (fraction * Math.PI) + crown * crown + delta * delta) / (2 * delta);
    input = { ...input, surface: { ...input.surface, profile: { start: [Math.sqrt(2 * R * rise - rise * rise), 0],
      segments: [{ to: [crown, rise - R + Math.sqrt(R * R - crown * crown)], radius_m: R, bulge: 'right' }] } } };
  }
  for (let evaluation = 1; evaluation <= 6; evaluation++) {
    const doc = evaluated(input, get), fast = searchProbe(brief, input, evaluation, read);
    const m = fast ? read(doc, brief, get, searchMeasureOptions) : read(doc, brief, get), faults = unmet(m, brief);
    const candidate: Plan = { ...input, measured: m, unmet: faults, evaluations: evaluation };
    if (!best || faults.length < best.unmet.length || faults.length === best.unmet.length &&
      Math.abs(m.usable_m2 - (brief.area_m2 ?? m.usable_m2)) < Math.abs(best.measured.usable_m2 - (brief.area_m2 ?? m.usable_m2))) {
      best = candidate; bestInput = input; bestExact = !fast;
    }
    const s = input.surface as any;
    if (!faults.length || s.kind === 'extrude' || s.kind === 'revolve') {
      if (!fast) return finish(candidate);
      const full = read(doc, brief, get);
      return finish({ ...input, measured: full, unmet: unmet(full, brief), evaluations: evaluation });
    }
    if (evaluation === 6) break;
    const target = brief.area_m2 ?? 24;
    let scale = Math.sqrt(target * 1.002 / Math.max(0.01, m.usable_m2));
    scale = Math.max(0.8, Math.min(1.3, scale));
    let next: any;
    if (s.kind === 'patch') next = { ...s, control: s.control.map((row: number[][]) => row.map(p => [p[0]! * scale, p[1]! * scale, p[2]!])) };
    else if (s.kind === 'formfind') next = { ...s, plan: { size_m: s.plan.size_m.map((x: number) => x * scale) },
      ...(faults.some(f => f.startsWith('openings')) ? { edge_q_ratio: evaluation === 1 ? 2 : Math.max(1, s.edge_q_ratio * 0.75) } : {}) };
    else if (s.torus_m) {
      // With tube radius held fixed, usable annular area grows linearly with major radius.
      next = { ...s, torus_m: [Math.max(s.torus_m[1] + 0.1, s.torus_m[0] * scale * scale), s.torus_m[1]] };
      // Larger annular facets carry longer members even when their panel grid is refined.
      if (2 * (next.torus_m[0] + next.torus_m[1]) * Math.sin(Math.PI / 8) > 5 && input.frame)
        input = { ...input, frame: { ...input.frame, rib_section: 'CHS114.3x4.5', purlin_section: 'CHS114.3x4.5' } };
      // Removing the whole underside cuts a torus into a genus-zero annulus. Retain one underside strip away from the doors.
      if (evaluation === 1 && get('cage').api.measure(s).handles === 0) {
        const bridge = Array.from({ length: 8 }, (_, i) => i).find(i => !s.remove.includes(`ring-${i}-0`))!;
        next.remove = s.remove.filter((id: string) => ![4, 5, 6, 7].some(j => id === `ring-${bridge}-${j}`));
        next.crease = ringFolds(next.remove);
      }
    }
    else {
      const box = [...s.box_m]; box[0] *= scale; box[1] *= scale;
      const doorFailed = (brief.openings ?? []).some(o => o.kind === 'door' && !m.openings.find(x => x.id === o.id)?.pass);
      if (doorFailed && evaluation >= 2 && evaluation <= 3) box[2] = Math.min(brief.height_max_m ?? 6, box[2] * 1.04);
      if (brief.form?.includes('tall')) box[2] = Math.max(box[2], 0.91 * Math.sqrt(m.footprint_m2) * scale);
      next = { ...s, box_m: box };
      if (evaluation === 1 && faults.some(f => f.startsWith('openings'))) {
        const remove = ['bottom-*'];
        for (const o of brief.openings ?? []) {
          if (o.side === 'top') { remove.push(s.extrude ? 'top-0-1' : 'top-1-1'); continue; }
          const model = norm(bearing[o.side] - input.north_deg), side = ({ 0: 'y1', 90: 'x1', 180: 'y0', 270: 'x0' } as Record<number, string>)[model]!;
          for (const i of [1, 2]) for (const j of o.kind === 'door' ? [0, 1, 2] : [1, 2]) remove.push(`${side}-${i}-${j}`);
        }
        next = { ...next, divisions: [4, 4, 4], remove };
      }

    }
    input = { ...input, surface: next as Surface };
    if (faults.some(f => f === 'site' || f === 'axis')) input = fitAspect(input, brief);
  }
  const closest = bestExact ? best! : exactPlan(bestInput!, brief, get, read, 6);
  return finish({ ...closest, evaluations: 6 });
}
