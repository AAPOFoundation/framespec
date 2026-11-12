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
  if (p.whole_purlins) phis.forEach((phi, j) => {   // one piece per purlin line, running over every rib, with a connection at each
    members.push({ id: `U${j + 1}`, role: 'purlin', section: purlin_section, shape: 'straight', start: at(phi, 0), end: at(phi, L), length_m: r6(L), mass_kg: mass(ctx, purlin_section, L) });
    ys.forEach((y, i) => connections.push({ id: `C${connections.length + 1}`, members: [`U${j + 1}`, `R${i + 1}`], at: at(phi, y), type: 'unresolved' })); });
  else phis.forEach((phi, j) => { for (let i = 0; i < nr; i++) {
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

// Three-centred arch (haunch, crown, haunch; tangent at both joints) extruded one bay and clad in cylinder pieces only: one per
// haunch and `crown_panels` equal pieces over the crown. Two panels start (corners[0]) exactly on a joint between arcs of
// different radius and two end there. Points are kept at full precision, as the product emits them: rounding would move a
// joint corner off one of its two arcs and hide the case this base exists for. No frame; it serves the panel checks.
export function buildJoint(ctx, p) {
  const { span_m: span, rise_m: rise, haunch_radius_m: r, length_m: L, crown_panels: n, sheet, joint_m = 0.01, id = 'shell-joint' } = p;
  const a = span / 2 - r, R = (a * a + rise * rise - r * r) / (2 * (rise - r));   // tangency: a^2 + (R - rise)^2 = (R - r)^2
  const theta = Math.asin(a / (R - r)), jx = R * Math.sin(theta), jz = rise - R + R * Math.cos(theta);   // the joint lies on the line of centres
  const crown = phi => [R * Math.sin(phi), rise - R + R * Math.cos(phi)], items = [];
  const piece = (from, to, radius, width) => items.push({ id: `P${items.length + 1}`, type: radius === r ? 'T1' : 'T2', kind: 'cylinder', radius_m: radius,
    corners: [[from[0], 0, from[1]], [to[0], 0, to[1]], [to[0], L, to[1]], [from[0], L, from[1]]], developed: { width_m: r6(width - joint_m), length_m: r6(L - joint_m) }, area_m2: r6(width * L) });
  piece([-span / 2, 0], [-jx, jz], r, r * (Math.PI / 2 - theta));
  for (let k = 0; k < n; k++) piece(crown(-theta + 2 * theta * k / n), crown(-theta + 2 * theta * (k + 1) / n), R, R * 2 * theta / n);
  piece([jx, jz], [span / 2, 0], r, r * (Math.PI / 2 - theta));
  return { framespec: 1, id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU',
    surface: { kind: 'extrude', length_m: L, profile: { start: [-span / 2, 0], segments: [{ to: [-jx, jz], radius_m: r, bulge: 'left' }, { to: [jx, jz], radius_m: R, bulge: 'left' }, { to: [span / 2, 0], radius_m: r, bulge: 'left' }] } },
    frame: { rules: {}, members: [], supports: [] }, panels: { sheet, joint_m, items }, connections: [], loads: loads(ctx, sheet), notice: NOTICE };
}

// The whole house shell on the same three-centred arch: at every rib station three rolled arcs (haunch, crown, haunch) joined at
// the tangent joints, straight purlins bay by bay along every seam between cladding pieces, and cylinder pieces half a bay long,
// so that one end of every piece falls between ribs and its long edges have to be carried by purlin lines. With
// `joint_purlins: false` the two purlin lines on the tangent joints are left out, which is what a frame laid out at equal
// divisions of the whole profile does: the pieces on either side of each joint then have one long edge with nothing behind it.
// Points are kept at full precision, as in buildJoint.
export function buildShell(ctx, p) {
  const { span_m: span, rise_m: rise, haunch_radius_m: r, length_m: L, crown_panels: n, rib_section, purlin_section, sheet, joint_m = 0.01, id = 'shell', joint_purlins = true } = p;
  const a = span / 2 - r, R = (a * a + rise * rise - r * r) / (2 * (rise - r)), theta = Math.asin(a / (R - r)), psi = (Math.PI / 2 + theta) / 2;
  const crown = phi => [R * Math.sin(phi), rise - R + R * Math.cos(phi)], haunch = (side, angle) => [side * (a + r * Math.sin(angle)), r * Math.cos(angle)];   // angle from the vertical
  const seams = [haunch(-1, Math.PI / 2), ...Array.from({ length: n + 1 }, (_, k) => crown(-theta + 2 * theta * k / n)), haunch(1, Math.PI / 2)];   // foot, joint, crown seams, joint, foot
  const hw = r * (Math.PI / 2 - theta), cw = 2 * R * theta / n, at = (q, y) => [q[0], y, q[1]];
  const nr = Math.max(1, Math.ceil(L / p.rib_spacing_m - 1e-9)), ys = Array.from({ length: nr + 1 }, (_, i) => L * i / nr), members = [], supports = [], connections = [];
  const join = (ids, where) => connections.push({ id: `C${connections.length + 1}`, members: ids, at: where, type: 'unresolved' });
  ys.forEach((y, i) => { const rib = (k, start, mid, end, radius, length) => members.push({ id: `R${i + 1}-${k}`, role: 'rib', section: rib_section, shape: 'arc', start: at(start, y), mid: at(mid, y), end: at(end, y), radius_m: radius, length_m: r6(length), mass_kg: mass(ctx, rib_section, length) });
    rib(1, seams[0], haunch(-1, psi), seams[1], r, hw); rib(2, seams[1], crown(0), seams[n + 1], R, n * cw); rib(3, seams[n + 1], haunch(1, psi), seams[n + 2], r, hw);
    join([`R${i + 1}-1`, `R${i + 1}-2`], at(seams[1], y)); join([`R${i + 1}-2`, `R${i + 1}-3`], at(seams[n + 1], y)); supports.push({ at: at(seams[0], y) }, { at: at(seams[n + 2], y) }); });
  seams.forEach((q, j) => { if (!joint_purlins && (j === 1 || j === n + 1)) return; const piece = j <= 1 ? 1 : j <= n ? 2 : 3;
    for (let i = 0; i < nr; i++) { const idp = `U${j + 1}-${i + 1}`, bay = L / nr;
      members.push({ id: idp, role: 'purlin', section: purlin_section, shape: 'straight', start: at(q, ys[i]), end: at(q, ys[i + 1]), length_m: r6(bay), mass_kg: mass(ctx, purlin_section, bay) });
      join([idp, `R${i + 1}-${piece}`], at(q, ys[i])); join([idp, `R${i + 2}-${piece}`], at(q, ys[i + 1])); } });
  const items = [], dy = L / (2 * nr);
  for (let j = 0; j < n + 2; j++) for (let i = 0; i < 2 * nr; i++) { const edge = j === 0 || j === n + 1, width = edge ? hw : cw, y0 = i * dy, y1 = y0 + dy;
    items.push({ id: `P${items.length + 1}`, type: edge ? 'T1' : 'T2', kind: 'cylinder', radius_m: edge ? r : R, corners: [at(seams[j], y0), at(seams[j + 1], y0), at(seams[j + 1], y1), at(seams[j], y1)],
      developed: { width_m: r6(width - joint_m), length_m: r6(dy - joint_m) }, area_m2: r6(width * dy) }); }
  return { framespec: 1, id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU',
    surface: { kind: 'extrude', length_m: L, profile: { start: seams[0], segments: [{ to: seams[1], radius_m: r, bulge: 'left' }, { to: seams[n + 1], radius_m: R, bulge: 'left' }, { to: seams[n + 2], radius_m: r, bulge: 'left' }] } },
    frame: { rules: { rib_spacing_m: r6(L / nr), purlin_spacing_m: r6(cw) }, members, supports }, panels: { sheet, joint_m, items }, connections, loads: loads(ctx, sheet), notice: NOTICE };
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
    const before = (k + n - 1) % n + 1;   // the ring arc that ends where this one starts; one connection names every member at a node
    connections.push({ id: `C${2 * k + 1}`, members: [`M${k + 1}`, `B${k + 1}`, `B${before}`], at: at(r1, k, z1), type: 'unresolved' }, { id: `C${2 * k + 2}`, members: [`M${k + 1}`, `T${k + 1}`, `T${before}`], at: at(r2, k, z2), type: 'unresolved' });
    items.push({ id: `P${k + 1}`, type: 'T1', kind: 'cone', corners: [at(r1, k, z1), at(r1, k + 1, z1), at(r2, k + 1, z2), at(r2, k, z2)],
      developed: { width_m: r6(2 * (outer - joint_m / 2) * Math.sin((phi - 2 * joint_m / (inner + outer)) / 2)),
        length_m: r6((outer - inner - joint_m) + 2 * (inner + joint_m / 2) * Math.sin((phi - 2 * joint_m / (inner + outer)) / 4) ** 2) },
      sector: { inner_radius_m: r6(inner), outer_radius_m: r6(outer), angle_deg: r6(phi * 180 / Math.PI) }, area_m2: r6(phi * (outer * outer - inner * inner) / 2) });
  }
  return { framespec: 1, id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU',
    surface: { kind: 'revolve', sweep_deg: 360, profile: { start: [r1, z1], segments: [{ to: [r2, z2] }] } },
    frame: { rules: { rib_spacing_m: r6(r1 * turn) }, members, supports }, panels: { sheet, joint_m, items }, connections, loads: loads(ctx, sheet), notice: NOTICE };
}

// Free-form shell: a bicubic patch over a square plan, raised in the middle. Members follow the iso-parametric lines as free
// 3D paths; every panel is double-curved and carries a grid of surface points. Nothing here can be rolled conventionally.
// A dome closed at the crown: a quarter circle of `radius_m` from the base to the axis, revolved. Rafters are meridian arcs
// from the base ring up to a crown ring of `crown_ring_radius_m`; the skin is `bands` rings of cone pieces between meridians and
// stops at the crown ring, as the frame does. No gore runs to the apex, so no sheet is rolled to a point, and the opening inside
// the ring is closed by a cap: one flat disc of the ring's radius at the ring's height, listed as a panel with `disc` and with
// the corners of the square around it (the shape the product writes); `cap: false` leaves the opening uncapped. One connection at each node names the rafter and the two ring arcs that
// meet there. Points are kept at full precision.
export function buildDome(ctx, p) {
  const { radius_m: R, crown_ring_radius_m: rc, bands: K, meridians: n, rafter_section, ring_section, sheet, joint_m = 0.01, id = 'dome' } = p;
  const top = Math.acos(rc / R), turn = 2 * Math.PI / n, at = (alpha, k) => [R * Math.cos(alpha) * Math.cos(turn * k), R * Math.cos(alpha) * Math.sin(turn * k), R * Math.sin(alpha)];
  const members = [], supports = [], connections = [], items = [];
  for (let k = 0; k < n; k++) { const before = (k + n - 1) % n + 1;
    members.push({ id: `M${k + 1}`, role: 'rafter', section: rafter_section, shape: 'arc', start: at(0, k), mid: at(top / 2, k), end: at(top, k), radius_m: R, length_m: r6(R * top), mass_kg: mass(ctx, rafter_section, R * top) });
    for (const [tag, alpha, r] of [['B', 0, R], ['T', top, rc]]) members.push({ id: `${tag}${k + 1}`, role: 'ring', section: ring_section, shape: 'arc', start: at(alpha, k), mid: at(alpha, k + 0.5), end: at(alpha, k + 1), radius_m: r, length_m: r6(r * turn), mass_kg: mass(ctx, ring_section, r * turn) });
    supports.push({ at: at(0, k) });
    connections.push({ id: `C${2 * k + 1}`, members: [`M${k + 1}`, `B${k + 1}`, `B${before}`], at: at(0, k), type: 'unresolved' }, { id: `C${2 * k + 2}`, members: [`M${k + 1}`, `T${k + 1}`, `T${before}`], at: at(top, k), type: 'unresolved' });
  }
  for (let j = 0; j < K; j++) { const a = top * j / K, b = top * (j + 1) / K, r1 = R * Math.cos(a), r2 = R * Math.cos(b), slant = 2 * R * Math.sin((b - a) / 2), outer = r1 * slant / (r1 - r2), inner = outer - slant, phi = turn * r1 / outer;
    for (let k = 0; k < n; k++) items.push({ id: `P${items.length + 1}`, type: `T${j + 1}`, kind: 'cone', corners: [at(a, k), at(a, k + 1), at(b, k + 1), at(b, k)],
      developed: { width_m: r6(2 * (outer - joint_m / 2) * Math.sin((phi - 2 * joint_m / (inner + outer)) / 2)),
        length_m: r6((outer - inner - joint_m) + 2 * (inner + joint_m / 2) * Math.sin((phi - 2 * joint_m / (inner + outer)) / 4) ** 2) },
      sector: { inner_radius_m: r6(inner), outer_radius_m: r6(outer), angle_deg: r6(phi * 180 / Math.PI) }, area_m2: r6(phi * (outer * outer - inner * inner) / 2) }); }
  const zc = R * Math.sin(top); if (p.cap !== false) items.push({ id: `P${items.length + 1}`, type: 'CAP', kind: 'flat', disc: { radius_m: rc, centre: [0, 0, zc] }, corners: [[-rc, -rc, zc], [rc, -rc, zc], [rc, rc, zc], [-rc, rc, zc]],
    developed: { width_m: r6(2 * rc - joint_m), length_m: r6(2 * rc - joint_m) }, area_m2: r6(Math.PI * rc * rc) });
  return { framespec: 1, id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU',
    surface: { kind: 'revolve', sweep_deg: 360, profile: { start: [R, 0], segments: [{ to: [0, R], radius_m: R, bulge: 'right' }] } },
    frame: { rules: { rib_spacing_m: r6(R * turn) }, members, supports }, panels: { sheet, joint_m, items }, connections, loads: loads(ctx, sheet), notice: NOTICE };
}

export function buildFree(ctx, p) {
  const { size_m: size, edge_m: edge, crown_m: crown, lines: n, section, sheet, joint_m = 0.01, id = 'shell-free', purlins = false } = p;
  const h = [[0, edge, edge, 0], [edge, crown, crown, edge], [edge, crown, crown, edge], [0, edge, edge, 0]];
  const surface = { kind: 'patch', control: h.map((row, i) => row.map((z, j) => [r6(-size / 2 + size * i / 3), r6(-size / 2 + size * j / 3), z])) };
  const at = (u, v) => pt(patchPoint(surface, u, v)), members = [], supports = [], connections = [], items = [];
  for (let k = 0; k <= n; k++) for (const dir of ['u', 'v']) {
    const path = Array.from({ length: 2 * n + 1 }, (_, i) => (dir === 'u' ? at(k / n, i / (2 * n)) : at(i / (2 * n), k / n)));
    const length = path.slice(1).reduce((sum, q, i) => sum + Math.hypot(q[0] - path[i][0], q[1] - path[i][1], q[2] - path[i][2]), 0);
    members.push({ id: `${dir.toUpperCase()}${k + 1}`, role: purlins && dir === 'v' ? 'purlin' : 'rib', section, shape: 'spline', approval: 'engineer', start: path[0], end: path.at(-1), path, length_m: r6(length), mass_kg: mass(ctx, section, length) });
    if (!purlins || dir === 'u') supports.push({ at: path[0] }, { at: path.at(-1) });   // with purlins, only the ribs stand on supports
  }
  // One connection at each crossing of a u-line and a v-line, listed u-line by u-line. With `purlins`, the v-lines are purlins
  // carried by the u-line ribs: only the ribs have supports, so the frame's levels make each purlin a run of bays between ribs.
  for (let a = 0; a <= n; a++) for (let b = 0; b <= n; b++) connections.push({ id: `C${connections.length + 1}`, members: [`V${b + 1}`, `U${a + 1}`], at: at(a / n, b / n), type: 'unresolved' });
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const uv = [i / n, j / n, (i + 1) / n, (j + 1) / n], grid = Array.from({ length: 5 }, (_, a) => Array.from({ length: 5 }, (_, b) => at(uv[0] + a / (4 * n), uv[1] + b / (4 * n))));
    const g = panelGeom({ id: 'x', kind: 'double', grid });
    items.push({ id: `P${items.length + 1}`, type: `T${items.length + 1}`, kind: 'double', uv, grid, developed: { width_m: r6(g.box[0] - joint_m), length_m: r6(g.box[1] - joint_m) }, area_m2: r6(g.area) });
  }
  return { framespec: 1, id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU', surface,
    frame: { rules: { rib_spacing_m: r6(size / n), ...(purlins ? { purlin_spacing_m: r6(size / n) } : {}) }, members, supports }, panels: { sheet, joint_m, items }, connections, loads: loads(ctx, sheet), notice: NOTICE };
}
export const FREE = { id: 'shell-free', size_m: 6, edge_m: 1, crown_m: 3, lines: 5, section: 'CHS88.9x4.0', sheet: 'AL5005-3.0-1500x3600' };
export const VAULT = { id: 'vault', span_m: 6, rise_m: 2.4, length_m: 9, rib_spacing_m: 3, purlin_spacing_m: 1.2, rib_section: 'SHS100x100x5.0', purlin_section: 'SHS75x75x4.0', sheet: 'AL5005-3.0-1500x3600' };
export const SHELL = { id: 'shell', span_m: 8, rise_m: 3, haunch_radius_m: 1.5, length_m: 12, rib_spacing_m: 3, crown_panels: 8, rib_section: 'SHS100x100x5.0', purlin_section: 'SHS75x75x4.0', sheet: 'AL5005-3.0-1500x3600' };
export const DOME = { id: 'dome', radius_m: 2, crown_ring_radius_m: 0.72, bands: 10, meridians: 16, rafter_section: 'CHS88.9x4.0', ring_section: 'CHS88.9x4.0', sheet: 'AL5005-3.0-1500x3600' };
export const CONE = { id: 'cone', r1_m: 3, r2_m: 1, z1_m: 0, z2_m: 1.5, meridians: 16, rafter_section: 'SHS75x75x4.0', ring_section: 'CHS88.9x4.0', sheet: 'AL5005-3.0-1500x3600' };
