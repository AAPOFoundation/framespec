import type { CurveProfile, Spec } from '../../model.ts';
import type { Brief, Get } from './types.ts';
import { bearing, headroom } from './types.ts';
import { section } from './swept.ts';
import type { Input } from './plan.ts';

/** A tall three-centred vault: internally tangent side arcs and a smaller crown, with no straight legs. */
export function tallVault(span_m: number, rise_m: number): CurveProfile {
  const a = span_m / 2, r = a / 2, R = (a * a + rise_m * rise_m - 2 * rise_m * r) / (2 * (a - r));
  const x = r * (R - a) / (R - r), z = R * (rise_m - r) / (R - r);
  return { start: [-a, 0], segments: [
    { to: [-x, z], radius_m: R, bulge: 'left' }, { to: [x, z], radius_m: r, bulge: 'left' }, { to: [a, 0], radius_m: R, bulge: 'left' },
  ] };
}

/** Exact stated span, with the least rise clearing 60% of it, subject to the height cap. */
export function statedVault(brief: Brief, get: Get): CurveProfile {
  const span = Math.min(...brief.plan_m!), h = headroom(brief), curve = get('curve').api;
  const profileAt = (rise: number) => rise <= span / 2 ? curve.segmental(span, rise) : tallVault(span, rise);
  const width = (rise: number) => section(profileAt(rise), curve).width(h);
  let lo = span / 2, hi = Math.max(lo, h + span), rise = lo;
  if (width(lo) < 0.6 * span) {
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (width(mid) < 0.6 * span) lo = mid; else hi = mid;
    }
    rise = hi;
  }
  rise = Math.min(rise, brief.height_max_m ?? Infinity);
  if (!(width(rise) > 0)) throw new Error(`brief.headroom_m: no clear width at the height cap; use height_max_m at least ${Number((h + 0.3).toFixed(2))} m, or lower headroom_m`);
  return profileAt(rise);
}

/** Retain the built proportions for partial edits; sizing remains a geometry-only operation. */
export function steering(input: Input, brief: Brief, previous: Spec | undefined, get: Get): Input {
  if (brief.plan_m || brief.diameter_m || previous?.brief?.plan_m || previous?.brief?.diameter_m) return input;
  if (!previous?.brief || JSON.stringify(previous.brief.form) !== JSON.stringify(brief.form)) return input;
  const old = previous.surface as any, next = input.surface as any, h = headroom(brief), before = headroom(previous.brief);
  if (next.kind !== old.kind) return input;
  if (old.kind === 'extrude') {
    const curve = get('curve').api, profile = old.profile ?? get('surface').api.normalise(old).profile;
    const s = section(profile, curve), area = brief.area_m2 ?? s.width(before) * old.length_m;
    let p = profile;
    if (h !== before) {
      const lift = h - before;
      // A raised arch with short grounded legs retains its clear width at the new headroom.
      if (lift > 0 && Math.abs(profile.start[1]) < 1e-8 && Math.abs(profile.segments.at(-1).to[1]) < 1e-8) {
        p = { start: profile.start, segments: [{ to: [profile.start[0], lift] },
          ...profile.segments.map((seg: any) => ({ ...seg, to: [seg.to[0], seg.to[1] + lift] })),
          { to: profile.segments.at(-1).to }] };
      } else if (s.width(h) <= 0) return input;
    }
    let length_m = area / section(p, curve).width(h);
    if (brief.site) {
      const long = Math.max(...brief.site.size_m), short = Math.min(...brief.site.size_m), alongNS = input.north_deg % 180 === 0;
      const axis = brief.site.long_axis;
      const maxLength = axis === 'ns' ? (alongNS ? long : short) : axis === 'ew' ? (alongNS ? short : long) : long;
      const maxSpan = axis === 'ns' ? (alongNS ? short : long) : axis === 'ew' ? (alongNS ? long : short) : short;
      if (length_m > maxLength) {
        // A turned vault must keep its ridge along the longer model dimension while fitting the plot.
        const vault = brief.form?.includes('vault'), span = vault ? Math.min(maxSpan, maxLength * 0.99) : maxSpan;
        const ceiling = vault ? brief.height_max_m ?? Math.max(s.high, h + Math.sqrt(area)) : Math.min(span / 2, brief.height_max_m ?? Infinity);
        const profileAt = (rise: number) => rise <= span / 2 ? curve.segmental(span, rise) : tallVault(span, rise);
        let rise = Math.min(s.high, ceiling), fitted = profileAt(rise), width = section(fitted, curve).width(h);
        if (width < area / maxLength && ceiling > rise) {
          // Consecutive taller/turn/grow edits may exhaust the available length. Solve the least extra rise on the same site.
          let lo = rise, hi = ceiling;
          if (section(profileAt(hi), curve).width(h) >= area / maxLength) {
            for (let i = 0; i < 40; i++) {
              const mid = (lo + hi) / 2;
              if (section(profileAt(mid), curve).width(h) < area / maxLength) lo = mid; else hi = mid;
            }
            rise = hi; fitted = profileAt(rise); width = section(fitted, curve).width(h);
          }
        }
        if (width > 0 && area / width <= maxLength + 1e-9) { p = fitted; length_m = area / width; }
      }
    }
    return { ...input, surface: { kind: 'extrude', profile: p, length_m } };
  }
  if (old.kind === 'revolve') {
    if (h === before && brief.area_m2 === previous.brief.area_m2) return { ...input, surface: old };
    return input;
  }
  if (old.kind === 'cage' && old.box_m && next.box_m) {
    const remove: string[] = [...(old.remove ?? [])], norm = (v: number) => (v % 360 + 360) % 360;
    const wall = (side: string, north: number) => ({ 0: 'y1', 90: 'x1', 180: 'y0', 270: 'x0' } as Record<number, string>)[norm(bearing[side as keyof typeof bearing] - north)];
    const moves = (previous.brief.openings ?? []).flatMap(o => {
      const now = brief.openings?.find(n => n.id === o.id);
      return now && now.side !== o.side && o.side !== 'top' && now.side !== 'top' ?
        [{ from: wall(o.side, previous.north_deg ?? 0), to: wall(now.side, input.north_deg) }] : [];
    });
    const same = (previous.brief.openings ?? []).length === (brief.openings ?? []).length;
    if (same) {
      const box = [...old.box_m];
      // Existing clear height can already satisfy the higher threshold. Preserve window sills and the envelope in that case.
      if (h > before) box[2] = Math.max(box[2], h + 0.3);
      return { ...input, surface: { ...old, box_m: box, remove: remove.map(id => {
        const move = moves.find(m => id.startsWith(`${m.from}-`)); return move ? id.replace(`${move.from}-`, `${move.to}-`) : id;
      }) } };
    }
  }
  return input;
}
