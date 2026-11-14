import { lengthOf, pointAt, segmentsOf, fault, positive } from './profile.ts';
import { arcRadius, segmental, threeCentred } from './arches.ts';
import { equalCuts } from './equal-cuts.ts';
export type { Point2, Profile, ProfileSegment, ProfilePoint, Seg } from './types.ts';

function angle(angle_deg: number): number {
  if (!Number.isFinite(angle_deg) || angle_deg < 0 || angle_deg > 360) {
    fault('angle_deg', 'outside one revolution', 'use 0 <= angle_deg <= 360');
  }
  return angle_deg * Math.PI / 180;
}

export const api = { segmentsOf, lengthOf, pointAt, segmental, threeCentred, equalCuts };
export const probes = {
  'profile.point': ({ profile, s }: { profile: Parameters<typeof pointAt>[0]; s: number }) => {
    const { x, z, tx, tz } = pointAt(profile, s);
    return { x, z, tx, tz };
  },
  'arc.length': ({ radius_m, angle_deg }: { radius_m: number; angle_deg: number }) =>
    positive(radius_m, 'radius_m') * angle(angle_deg),
  'arc.sagitta': ({ radius_m, chord_m }: { radius_m: number; chord_m: number }) => {
    positive(radius_m, 'radius_m');
    if (!Number.isFinite(chord_m) || chord_m < 0 || chord_m / 2 > radius_m) {
      fault('chord_m', 'outside the circle', `use 0 <= chord_m <= ${2 * radius_m}`);
    }
    const ratio = chord_m / (2 * radius_m);
    return (chord_m / 2) * ratio / (1 + Math.sqrt((1 - ratio) * (1 + ratio)));
  },
  'arc.radius': ({ chord_m, rise_m }: { chord_m: number; rise_m: number }) => arcRadius(chord_m, rise_m),
  'arch.segmental': ({ span_m, rise_m }: { span_m: number; rise_m: number }) => {
    const profile = segmental(span_m, rise_m);
    return { radius_m: profile.segments[0]!.radius_m!, length_m: lengthOf(profile) };
  },
  'arch.three_centred': ({ span_m, rise_m, haunch_radius_m }: {
    span_m: number; rise_m: number; haunch_radius_m: number;
  }) => {
    const profile = threeCentred(span_m, rise_m, haunch_radius_m);
    return { crown_radius_m: profile.segments[1]!.radius_m!, length_m: lengthOf(profile) };
  },
  'strip.sag': ({ radius_m, angle_deg, strips }: { radius_m: number; angle_deg: number; strips: number }) => {
    positive(radius_m, 'radius_m');
    if (!Number.isInteger(strips) || strips < 1) fault('strips', 'not a positive integer', 'use strips >= 1');
    return 2 * radius_m * Math.sin(angle(angle_deg) / (4 * strips)) ** 2;
  },
};

export default { id: 'curve', kind: 'geometry', version: 1, api, probes };
