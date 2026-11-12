// builders.mjs: direct construction of two known-good design documents, used to write fixtures/design/base/*.json
// (see build-fixtures.mjs) and by the stub tool table. It is judge-side fixture code, not the product's generator:
// the product builds the same documents through its curve, framing and panel modules.
import { sectionProps } from '../lib/section.mjs';
import { patchPoint } from '../lib/patch.mjs';
import { panelGeom } from '../lib/geom.mjs';

export const NOTICE = 'Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.';
const r6 = x => Math.round(x * 1e6) / 1e6, pt = p => p.map(r6);
const mass = (ctx, name, length) => r6(length * (ctx.catalog.get(name)?.props.mass_kg_m ?? 0));
const usable = (ctx, sheetName) => { const s = ctx.cladding.get(sheetName), e = ctx.lim('cladding.edge_allowance_m'); return s ? [s.width_m - 2 * e, s.length_m - 2 * e] : [1, 2]; };
const loads = (ctx, sheetName) => ({ preliminary: true, roof_live_kpa: ctx.lim('prelim.roof_live_kpa'),
  cladding_dead_kpa: r6(ctx.lim('cladding.density_kg_m3') * 9.81 * (ctx.cladding.get(sheetName)?.thickness_mm ?? 3) / 1e6) });

// Barrel vault: a segmental arch of span and rise, extruded along y. Ribs are rolled arcs; purlins are straight between ribs.
export function buildVault(ctx, p) {
  const { span_m: span, rise_m: rise, length_m: L, rib_section, purlin_section, sheet, joint_m = 0.01, id = 'vault' } = p;
  const R = (span * span / 4 + rise * rise) / (2 * rise), theta = Math.asin(Math.min(1, span / 2 / R)), S = 2 * R * theta;
  const at = (phi, y) => pt([R * Math.sin(phi), y, rise - R + R * Math.cos(phi)]);
  const nr = Math.max(1, Math.ceil(L / p.rib_spacing_m - 1e-9)), np = Math.max(1, Math.ceil(S / p.purlin_spacing_m - 1e-9));
  const ys = Array.from({ length: nr + 1 }, (_, i) => L * i / nr), phis = Array.from({ length: np + 1 }, (_, j) => -theta + 2 * theta * j / np);
  const members = [], supports = [], connections = [];
  ys.forEach((y, i) => {
    members.push({ id: `R${i + 1}`, role: 'rib', section: rib_section, shape: 'arc', start: at(-theta, y), mid: at(0, y), end: at(theta, y),
      radius_m: r6(R), length_m: r6(S), mass_kg: mass(ctx, rib_section, S) });
    supports.push({ at: at(-theta, y) }, { at: at(theta, y) });
  });
  phis.forEach((phi, j) => { for (let i = 0; i < nr; i++) {
    const idp = `U${j + 1}-${i + 1}`, bay = L / nr;
    members.push({ id: idp, role: 'purlin', section: purlin_section, shape: 'straight', start: at(phi, ys[i]), end: at(phi, ys[i + 1]), length_m: r6(bay), mass_kg: mass(ctx, purlin_section, bay) });
    connections.push({ id: `C${connections.length + 1}`, members: [idp, `R${i + 1}`], at: at(phi, ys[i]), type: 'unresolved' },
      { id: `C${connections.length + 2}`, members: [idp, `R${i + 2}`], at: at(phi, ys[i + 1]), type: 'unresolved' });
  } });
  const [uw, ul] = usable(ctx, sheet), arcBay = S / np, lenBay = L / nr;
  const ka = Math.max(1, Math.ceil(arcBay / (p.panel_width_m ?? uw) - 1e-9)), kl = Math.max(1, Math.ceil(lenBay / (p.panel_length_m ?? ul) - 1e-9));
  const items = [], dphi = 2 * theta / (np * ka), dy = L / (nr * kl);
  for (let j = 0; j < np * ka; j++) for (let i = 0; i < nr * kl; i++) {
    const a = -theta + j * dphi, b = a + dphi, y0 = i * dy, y1 = y0 + dy;
    items.push({ id: `P${items.length + 1}`, type: 'T1', kind: 'cylinder', radius_m: r6(R), corners: [at(a, y0), at(b, y0), at(b, y1), at(a, y1)],
      developed: { width_m: r6(R * dphi - joint_m), length_m: r6(dy - joint_m) }, area_m2: r6(R * dphi * dy) });
  }
  return { framespec: 1, id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU',
    surface: { kind: 'extrude', length_m: L, profile: { start: [r6(-span / 2), 0], segments: [{ to: [r6(span / 2), 0], radius_m: r6(R), bulge: 'left' }] } },
    frame: { rules: { rib_spacing_m: r6(L / nr), purlin_spacing_m: r6(arcBay) }, members, supports },
    panels: { sheet, joint_m, items }, connections, loads: loads(ctx, sheet), notice: NOTICE };
}

// Cone frustum pavilion: a straight profile from radius r1 at z1 to radius r2 at z2, revolved about z.
// Meridian rafters are straight; the two rings are rolled arcs between rafters; every panel is one developable cone piece.
export function buildCone(ctx, p) {
  const { r1_m: r1, r2_m: r2, z1_m: z1 = 0, z2_m: z2, meridians: n, rafter_section, ring_section, sheet, joint_m = 0.01, id = 'cone' } = p;
  const slant = Math.hypot(r1 - r2, z2 - z1), turn = 2 * Math.PI / n, at = (r, k, z) => pt([r * Math.cos(turn * k), r * Math.sin(turn * k), z]);
  const members = [], supports = [], connections = [], items = [];
  const outer = r1 * slant / (r1 - r2), inner = outer - slant, phi = turn * r1 / outer;
  for (let k = 0; k < n; k++) {
    members.push({ id: `M${k + 1}`, role: 'rafter', section: rafter_section, shape: 'straight', start: at(r1, k, z1), end: at(r2, k, z2), length_m: r6(slant), mass_kg: mass(ctx, rafter_section, slant) });
    for (const [tag, r, z] of [['B', r1, z1], ['T', r2, z2]]) members.push({ id: `${tag}${k + 1}`, role: 'ring', section: ring_section, shape: 'arc',
      start: at(r, k, z), mid: at(r, k + 0.5, z), end: at(r, k + 1, z), radius_m: r6(r), length_m: r6(r * turn), mass_kg: mass(ctx, ring_section, r * turn) });
    supports.push({ at: at(r1, k, z1) });
    connections.push({ id: `C${k + 1}`, members: [`M${k + 1}`, `B${k + 1}`], at: at(r1, k, z1), type: 'unresolved' });
    items.push({ id: `P${k + 1}`, type: 'T1', kind: 'cone', corners: [at(r1, k, z1), at(r1, k + 1, z1), at(r2, k + 1, z2), at(r2, k, z2)],
      developed: { width_m: r6(2 * outer * Math.sin(phi / 2) - joint_m), length_m: r6(outer - inner * Math.cos(phi / 2) - joint_m) },
      sector: { inner_radius_m: r6(inner), outer_radius_m: r6(outer), angle_deg: r6(phi * 180 / Math.PI) }, area_m2: r6(phi * (outer * outer - inner * inner) / 2) });
  }
  return { framespec: 1, id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU',
    surface: { kind: 'revolve', sweep_deg: 360, profile: { start: [r1, z1], segments: [{ to: [r2, z2] }] } },
    frame: { rules: { rib_spacing_m: r6(r1 * turn) }, members, supports }, panels: { sheet, joint_m, items }, connections, loads: loads(ctx, sheet), notice: NOTICE };
}

// Free-form shell: a bicubic patch over a square plan, raised in the middle. Members follow the iso-parametric lines as free
// 3D paths; every panel is double-curved and carries a grid of surface points. Nothing here can be rolled conventionally.
export function buildFree(ctx, p) {
  const { size_m: size, edge_m: edge, crown_m: crown, lines: n, section, sheet, joint_m = 0.01, id = 'shell-free' } = p;
  const h = [[0, edge, edge, 0], [edge, crown, crown, edge], [edge, crown, crown, edge], [0, edge, edge, 0]];
  const surface = { kind: 'patch', control: h.map((row, i) => row.map((z, j) => [r6(-size / 2 + size * i / 3), r6(-size / 2 + size * j / 3), z])) };
  const at = (u, v) => pt(patchPoint(surface, u, v)), members = [], supports = [], connections = [], items = [];
  for (let k = 0; k <= n; k++) for (const dir of ['u', 'v']) {
    const path = Array.from({ length: 2 * n + 1 }, (_, i) => (dir === 'u' ? at(k / n, i / (2 * n)) : at(i / (2 * n), k / n)));
    const length = path.slice(1).reduce((sum, q, i) => sum + Math.hypot(q[0] - path[i][0], q[1] - path[i][1], q[2] - path[i][2]), 0);
    members.push({ id: `${dir.toUpperCase()}${k + 1}`, role: 'rib', section, shape: 'spline', approval: 'engineer', start: path[0], end: path.at(-1), path, length_m: r6(length), mass_kg: mass(ctx, section, length) });
    supports.push({ at: path[0] }, { at: path.at(-1) });
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const uv = [i / n, j / n, (i + 1) / n, (j + 1) / n], grid = Array.from({ length: 5 }, (_, a) => Array.from({ length: 5 }, (_, b) => at(uv[0] + a / (4 * n), uv[1] + b / (4 * n))));
    const g = panelGeom({ id: 'x', kind: 'double', grid });
    items.push({ id: `P${items.length + 1}`, type: `T${items.length + 1}`, kind: 'double', uv, grid, developed: { width_m: r6(g.box[0] - joint_m), length_m: r6(g.box[1] - joint_m) }, area_m2: r6(g.area) });
  }
  return { framespec: 1, id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU', surface,
    frame: { rules: { rib_spacing_m: r6(size / n) }, members, supports }, panels: { sheet, joint_m, items }, connections, loads: loads(ctx, sheet), notice: NOTICE };
}
export const FREE = { id: 'shell-free', size_m: 6, edge_m: 1, crown_m: 3, lines: 5, section: 'CHS88.9x4.0', sheet: 'AL5005-3.0-1500x3600' };
export const VAULT = { id: 'vault', span_m: 6, rise_m: 2.4, length_m: 9, rib_spacing_m: 3, purlin_spacing_m: 1.2, rib_section: 'SHS100x100x5.0', purlin_section: 'SHS75x75x4.0', sheet: 'AL5005-3.0-1500x3600' };
export const CONE = { id: 'cone', r1_m: 3, r2_m: 1, z1_m: 0, z2_m: 1.5, meridians: 16, rafter_section: 'SHS75x75x4.0', ring_section: 'CHS88.9x4.0', sheet: 'AL5005-3.0-1500x3600' };
