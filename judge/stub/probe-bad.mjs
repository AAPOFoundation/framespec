// STUB, deliberately wrong: the mistakes a first build tends to make. The oracle check must score this low.
import { closed } from '../lib/oracle-methods.mjs';
const rad = deg => deg * Math.PI / 180;
export const probes = { ...closed,
  'arc.length': i => 2 * i.radius_m * Math.sin(rad(i.angle_deg) / 2),                      // chord in place of arc
  'arch.segmental': i => ({ radius_m: closed['arc.radius']({ chord_m: i.span_m, rise_m: i.rise_m }), length_m: i.span_m }),
  'arch.three_centred': i => ({ crown_radius_m: i.span_m / 2, length_m: Math.PI * i.span_m / 2 }),   // treated as a semicircle
  'surface.area': i => closed['surface.area']({ surface: { ...i.surface, profile: { ...i.surface.profile, segments: i.surface.profile.segments.map(s => ({ to: s.to })) } } }),   // arcs flattened to chords
  'section.properties': i => closed['section.properties']({ ...i, r_out_mm: 0, ...(i.family === 'RHS' ? { b_mm: i.d_mm, d_mm: i.b_mm } : {}) }),   // corners ignored, b and d swapped
  'panel.cylinder_grid': i => { const g = closed['panel.cylinder_grid'](i), across = Math.floor(i.radius_m * rad(i.angle_deg) / i.max_width_m); return { ...g, across, count: across * g.along }; },
  'panel.cone_development': i => ({ ...closed['panel.cone_development'](i), angle_deg: closed['panel.cone_development'](i).angle_deg * Math.PI / 180 }),   // radians reported as degrees
  'beam.deflection': i => closed['beam.deflection'](i) / 5,                                 // the 5 dropped from 5/384
  'surface.curvature': i => ({ gauss_per_m2: Math.abs(closed['surface.curvature'](i).gauss_per_m2) * (i.surface.kind === 'patch' ? 1 : 2) }),   // sign lost; mean curvature confused with Gaussian
  'steel.mass': undefined,                                                                   // probe missing
};
