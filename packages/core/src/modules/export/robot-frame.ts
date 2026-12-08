import type { Connection, DesignDoc, Member, Point3 } from '../../model.ts';
import { centreline, cross, dot, sub } from './parts-geometry.ts';

export const ROBOT_CELL = {
  id: 'tube-laser-weld-waam-2026', verified: false,
  source: 'public BLM tube-laser, Path robotic-weld, MX3D WAAM & AS/NZS 1170.2 screening placeholders (unverified)',
  tube_laser: { max_section_mm: 240, max_length_mm: 12000, max_bevel_deg: 45, tab_mm: [12, 6] as const, min_bend_radius_ratio: 5 },
  weld: { min_torch_angle_deg: 35, max_laser_cope_members: 4, nominal_leg_mm: 6 },
  waam: { max_node_bbox_mm: 900, max_overhang_deg: 45, stub_length_mm: 120, wall_mm: 8 },
  wind_uplift: { q_ref_kpa: 0.72, cpe_open: 0.9, cpe_enclosed: 0.7, gravity_m_s2: 9.81 },
};
export const scale = (p: Point3, n: number): Point3 => p.map(x => x * n) as Point3;
export const add = (a: Point3, b: Point3): Point3 => a.map((x, i) => x + b[i]!) as Point3;
export function unit(p: Point3): Point3 {
  const n = Math.hypot(...p);
  if (!Number.isFinite(n) || n < 1e-12) throw new Error('robot: degenerate direction; supply finite, nonzero member segments');
  return scale(p, 1 / n);
}
const angle = (a: Point3, b: Point3) => Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180 / Math.PI;
const show = (n: number) => Number(n.toFixed(6));
const ordered = <T extends { id: string }>(rows: T[]): T[] => [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
export type RobotSection = { family: 'CHS' | 'SHS' | 'RHS' | 'I' | 'custom'; depth_mm: number; width_mm: number; wall_mm: number };
export function robotSection(member: Member): RobotSection {
  const c = member.custom;
  if (c) {
    if (c.family === 'CHS') return { family: c.family, depth_mm: c.od_mm, width_mm: c.od_mm, wall_mm: c.t_mm };
    if (c.family === 'I') return { family: c.family, depth_mm: c.d_mm, width_mm: c.bf_mm, wall_mm: c.tw_mm };
    return { family: c.family, depth_mm: c.d_mm, width_mm: c.b_mm, wall_mm: c.t_mm };
  }
  const match = /^(CHS|SHS|RHS|I)(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)(?:x(\d+(?:\.\d+)?))?$/i.exec(member.section);
  if (!match) return { family: 'custom', depth_mm: 100, width_mm: 100, wall_mm: 5 };
  const family = match[1]!.toUpperCase() as RobotSection['family'], depth_mm = Number(match[2]);
  return { family, depth_mm, width_mm: family === 'CHS' ? depth_mm : Number(match[3]),
    wall_mm: Number(family === 'CHS' ? match[3] : match[4] ?? 5) };
}
function memberDfm(member: Member, profile?: string) {
  const section = robotSection(member), { depth_mm, width_mm } = section, path_m = centreline(member);
  const section_ok = Math.max(depth_mm, width_mm) <= ROBOT_CELL.tube_laser.max_section_mm;
  const length_ok = member.length_m * 1000 <= ROBOT_CELL.tube_laser.max_length_mm + 1e-6;
  const bend_ok = member.shape === 'arc' ? member.radius_m * 1000 >= 5 * depth_mm - 1e-6
    : member.shape !== 'spline' || profile === 'robotic-forming';
  const issues: string[] = [];
  if (!section_ok) issues.push(`member ${member.id}: section ${show(Math.max(depth_mm, width_mm))} mm > 240 mm; choose a section <= 240 mm`);
  if (!length_ok) issues.push(`member ${member.id}: length ${show(member.length_m * 1000)} mm > 12000 mm; split into lengths <= 12000 mm`);
  if (!bend_ok) issues.push(member.shape === 'arc'
    ? `member ${member.id}: bend radius ${show(member.radius_m * 1000)} mm < ${show(5 * depth_mm)} mm (5 x depth); increase radius or reduce section depth`
    : `member ${member.id}: spline requires robotic-forming; switch profile to robotic-forming or use straight/arc members`);
  return { id: member.id, shape: member.shape, ...section, path_m, length_mm: member.length_m * 1000,
    section_ok, length_ok, bend_ok, pass: !issues.length, issues, fix: issues.length ? issues.join('; ') : null };
}
export type RobotRay = RobotSection & { member_id: string; end: 'start' | 'end' | 'crossing'; dir: Point3 };
function outgoing(member: Member, at: Point3): RobotRay[] {
  const pts = centreline(member).filter((p, i, all) => !i || Math.hypot(...sub(p, all[i - 1]!)) > 1e-12);
  if (pts.length < 2) throw new Error(`robot: member ${member.id} has no centreline tangent; supply nonzero geometry`);
  const ray = (end: RobotRay['end'], dir: Point3): RobotRay => ({ member_id: member.id, end, dir: unit(dir), ...robotSection(member) });
  if (Math.hypot(...sub(at, pts[0]!)) <= 1e-6) return [ray('start', sub(pts[1]!, pts[0]!))];
  if (Math.hypot(...sub(at, pts.at(-1)!)) <= 1e-6) return [ray('end', sub(pts.at(-2)!, pts.at(-1)!))];
  let best = 0, distance = Infinity, fraction = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = sub(pts[i + 1]!, pts[i]!), t = Math.max(0, Math.min(1, dot(sub(at, pts[i]!), d) / dot(d, d)));
    const gap = Math.hypot(...sub(at, add(pts[i]!, scale(d, t))));
    if (gap < distance) { distance = gap; best = i; fraction = t; }
  }
  // At an interior vertex use both adjacent segments, preserving a kink or curved crossing.
  const vertex = fraction <= 1e-9 ? best : fraction >= 1 - 1e-9 ? best + 1 : -1;
  if (vertex > 0 && vertex < pts.length - 1) return [ray('crossing', sub(pts[vertex - 1]!, pts[vertex]!)),
    ray('crossing', sub(pts[vertex + 1]!, pts[vertex]!))];
  const tangent = sub(pts[best + 1]!, pts[best]!);
  return [ray('crossing', tangent), ray('crossing', scale(tangent, -1))];
}
// Six cardinal directions plus sixty Fibonacci samples: exactly 66, without random state.
export const ROBOT_DIRECTIONS: Point3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ...Array.from({ length: 60 }, (_, i): Point3 => {
    const z = 1 - 2 * (i + 0.5) / 60, r = Math.sqrt(1 - z * z), a = i * Math.PI * (3 - Math.sqrt(5));
    return [r * Math.cos(a), r * Math.sin(a), z];
  })];
function approach(rays: RobotRay[]) {
  const sum = rays.reduce((s, r) => add(s, r.dir), [0, 0, 0] as Point3);
  const candidates = [...ROBOT_DIRECTIONS, ...(Math.hypot(...sum) > 1e-12 ? [unit(scale(sum, -1))] : [])];
  const clearance = (d: Point3) => Math.min(180, ...rays.map(r => angle(d, r.dir)));
  const torch_approach = candidates.reduce((best, d) => clearance(d) > clearance(best) ? d : best);
  return { torch_approach, torch_clearance_deg: clearance(torch_approach) };
}
export type WaamNode = {
  id: string; connection_id: string; at_mm: Point3; hub_radius_mm: number; stub_length_mm: number; wall_mm: number;
  rays: RobotRay[]; stub_tips_mm: Point3[]; bbox_mm: Point3; bbox_ok: boolean; build_axis: Point3; max_overhang_deg: number;
  overhang_warning: string | null; pass: boolean; fix: string | null; step_file: string;
};
function waam(conn: Connection, rays: RobotRay[], maxDepth: number, coping_zone_mm: number): WaamNode {
  const hub_radius_mm = Math.max(maxDepth * 0.65, 60), at_mm = scale(conn.at, 1000);
  const stub_length_mm = Math.max(120, Math.min(350, Math.round(coping_zone_mm)));
  const tips = rays.map(r => scale(r.dir, stub_length_mm));
  const bbox_mm = [0, 1, 2].map(k => Math.max(hub_radius_mm, ...tips.map(p => p[k]! + maxDepth / 2))
    - Math.min(-hub_radius_mm, ...tips.map(p => p[k]! - maxDepth / 2))) as Point3;
  const overhang = (d: Point3) => Math.max(0, ...rays.map(r => Math.acos(Math.min(1, Math.abs(dot(d, r.dir)))) * 180 / Math.PI));
  const build_axis = ROBOT_DIRECTIONS.reduce((best, d) => overhang(d) < overhang(best) ? d : best);
  const max_overhang_deg = overhang(build_axis), bbox_ok = Math.max(...bbox_mm) <= ROBOT_CELL.waam.max_node_bbox_mm + 1e-6;
  return { id: conn.id, connection_id: conn.id, at_mm, hub_radius_mm, stub_length_mm, wall_mm: ROBOT_CELL.waam.wall_mm,
    rays, stub_tips_mm: tips.map(p => add(at_mm, p)), bbox_mm, bbox_ok, build_axis, max_overhang_deg,
    overhang_warning: max_overhang_deg > ROBOT_CELL.waam.max_overhang_deg + 1e-6
      ? `connection ${conn.id}: stub overhang ${show(max_overhang_deg)} deg > 45 deg; multi-axis robotic WAAM tilt-turn positioner required` : null,
    pass: bbox_ok, fix: bbox_ok ? null : `connection ${conn.id}: WAAM bbox ${bbox_mm.map(show).join(' x ')} mm > 900 mm; reduce section size or split the node`,
    step_file: '' };
}
export type WeldSeam = {
  id: string; connection_id: string; strategy: 'laser-cope-tab' | 'waam-node'; member_id?: string;
  at_mm: Point3; normal: Point3; torch_approach: Point3; min_angle_deg: number; torch_clearance_deg: number;
  leg_mm: number; pass: boolean; notice: string;
};
function joint(conn: Connection, byId: Map<string, Member>, doc: DesignDoc, nodes: WaamNode[], seams: WeldSeam[]) {
  const ids = [...new Set(conn.members)].sort(), incident = ids.map(id => byId.get(id)).filter((m): m is Member => !!m);
  const rays = incident.flatMap(m => outgoing(m, conn.at)), maxDepth = Math.max(0, ...rays.map(r => Math.max(r.depth_mm, r.width_mm)));
  let min_angle_deg = 180;
  for (let i = 0; i < rays.length; i++) for (const r of rays.slice(i + 1)) min_angle_deg = Math.min(min_angle_deg, angle(rays[i]!.dir, r.dir));
  const coping_zone_mm = conn.node?.zone_m ? conn.node.zone_m * 1000
    : min_angle_deg < 90 ? maxDepth / Math.max(0.15, Math.sin(min_angle_deg * Math.PI / 180)) : maxDepth;
  const torch = approach(rays), torch_ok = min_angle_deg >= 35 - 1e-6 && torch.torch_clearance_deg >= 35 - 1e-6;
  const needsWaam = rays.length > 4 || min_angle_deg < 35 - 1e-6 || incident.some(m => m.shape === 'spline');
  let strategy: 'laser-cope-tab' | 'waam-node' | 'refused' = 'laser-cope-tab', pass = true, fix: string | null = null;
  let node: WaamNode | undefined;
  if (ids.length !== incident.length || !rays.length) {
    strategy = 'refused'; pass = false; fix = `connection ${conn.id}: missing incident members; repair connection member references`;
  } else if (needsWaam && doc.profile === 'robotic-forming') {
    strategy = 'waam-node'; node = waam(conn, rays, maxDepth, coping_zone_mm); nodes.push(node); pass = node.pass; fix = node.fix;
  } else if (needsWaam) {
    strategy = 'refused'; pass = false;
    const reasons = [min_angle_deg < 35 - 1e-6 ? `min angle ${show(min_angle_deg)} deg (< 35 deg weld torch cone)` : '',
      rays.length > 4 ? `${rays.length} rays (> 4)` : '', incident.some(m => m.shape === 'spline') ? 'spline incident member' : ''].filter(Boolean);
    fix = `connection ${conn.id}: ${reasons.join(' or ')}; increase rib/purlin spacing or switch profile to robotic-forming for MX3D-class WAAM printed nodes`;
  }
  const seam = (id: string, at_mm: Point3, normal: Point3, member_id?: string): WeldSeam => ({
    id, connection_id: conn.id, strategy: strategy as WeldSeam['strategy'], ...(member_id ? { member_id } : {}), at_mm, normal,
    ...torch, min_angle_deg, leg_mm: ROBOT_CELL.weld.nominal_leg_mm, pass, notice: doc.notice });
  if (strategy === 'laser-cope-tab') {
    const n = rays.length > 1 ? cross(rays[0]!.dir, rays[1]!.dir) : torch.torch_approach;
    seams.push(seam(`${conn.id}:cope`, scale(conn.at, 1000), Math.hypot(...n) > 1e-12 ? unit(n) : torch.torch_approach));
  } else if (node) rays.forEach((r, i) => seams.push(seam(`${conn.id}:stub-${i + 1}`, node!.stub_tips_mm[i]!, r.dir, r.member_id)));
  return { id: conn.id, at_mm: scale(conn.at, 1000), rays, min_angle_deg, coping_zone_mm, ...torch, torch_ok, strategy, pass, fix,
    interlock_tab_mm: strategy === 'laser-cope-tab' ? ROBOT_CELL.tube_laser.tab_mm : null,
    cope_bevel_deg: strategy === 'laser-cope-tab' ? Math.min(45, Math.max(0, 90 - min_angle_deg)) : null };
}
function wind(doc: DesignDoc) {
  const panels = ordered(doc.panels.items), members = ordered(doc.frame.members);
  const total_panel_area_m2 = panels.reduce((s, p) => s + p.area_m2, 0);
  const points = [...members.flatMap(centreline), ...panels.flatMap(p => p.kind === 'double' ? p.grid.flat() : p.corners)];
  const extent = (k: number) => points.length ? Math.max(...points.map(p => p[k]!)) - Math.min(...points.map(p => p[k]!)) : 0;
  const plan_area_m2 = doc.brief_measured?.footprint_m2 ?? (total_panel_area_m2 > 0 ? total_panel_area_m2 * 0.85 : extent(0) * extent(1));
  const steel_mass_kg = members.reduce((s, m) => s + m.mass_kg, 0), g = ROBOT_CELL.wind_uplift.gravity_m_s2;
  const cladding_mass_kg = doc.loads.cladding_dead_kpa * total_panel_area_m2 * 1000 / g;
  // No enclosure flag exists in DesignDoc: retain the conservative open-canopy placeholder.
  const cpe_uplift = ROBOT_CELL.wind_uplift.cpe_open, dead_kn = steel_mass_kg * g / 1000 + doc.loads.cladding_dead_kpa * total_panel_area_m2;
  const gross_uplift_kn = ROBOT_CELL.wind_uplift.q_ref_kpa * cpe_uplift * plan_area_m2;
  const net_uplift_kn = Math.max(0, gross_uplift_kn - 0.9 * dead_kn), support_count = doc.frame.supports.length;
  return { preliminary: true, verified: false,
    basis: 'Preliminary AS/NZS 1170.2 screening placeholder (Region A2 ref); not certified; licensed engineer must verify wind/uplift and anchors.',
    area_basis: doc.brief_measured ? 'brief_measured.footprint_m2' : total_panel_area_m2 > 0 ? 'panel area sum x 0.85' : 'XY vertex bounds',
    plan_area_m2, total_panel_area_m2, steel_mass_kg, cladding_mass_kg, dead_kn, cpe_uplift, gross_uplift_kn, net_uplift_kn, support_count,
    anchor_tension_kn: support_count > 0 ? net_uplift_kn / support_count : net_uplift_kn, tie_down_required: net_uplift_kn > 0 };
}
export type RobotSummary = {
  cell: string; pass: boolean; members_total: number; members_passed: number; members_failed: number; connections_total: number;
  laser_cope_joints: number; waam_nodes: number; refused_joints: number; worst_angle_deg: number; worst_item: string | null;
  net_uplift_kn: number; anchor_tension_kn: number; tie_down_required: boolean; fix: string | null;
};
export function robotAnalysis(doc: DesignDoc) {
  const members = ordered(doc.frame.members).map(m => memberDfm(m, doc.profile)), byId = new Map(doc.frame.members.map(m => [m.id, m]));
  const waam_nodes: WaamNode[] = [], weld_seams: WeldSeam[] = [], used = new Set<string>();
  const connections = ordered(doc.connections).map(c => joint(c, byId, doc, waam_nodes, weld_seams));
  for (const node of waam_nodes) {
    const stem = 'node-' + (node.id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'joint');
    let name = `${stem}.stp`, suffix = 2;
    while (used.has(name.toLowerCase())) name = `${stem}-${suffix++}.stp`;
    used.add(name.toLowerCase()); node.step_file = name;
  }
  const wind_uplift = wind(doc), passed = members.filter(m => m.pass).length;
  const worstJoint = [...connections].sort((a, b) => Number(a.pass) - Number(b.pass) || a.min_angle_deg - b.min_angle_deg)[0];
  const worst = members.find(m => !m.pass) ?? connections.find(c => !c.pass) ?? worstJoint;
  const summary: RobotSummary = { cell: ROBOT_CELL.id, pass: passed === members.length && connections.every(c => c.pass),
    members_total: members.length, members_passed: passed, members_failed: members.length - passed, connections_total: connections.length,
    laser_cope_joints: connections.filter(c => c.strategy === 'laser-cope-tab').length, waam_nodes: waam_nodes.length,
    refused_joints: connections.filter(c => c.strategy === 'refused').length, worst_angle_deg: Math.min(180, ...connections.map(c => c.min_angle_deg)),
    worst_item: worst?.id ?? null, net_uplift_kn: wind_uplift.net_uplift_kn, anchor_tension_kn: wind_uplift.anchor_tension_kn,
    tie_down_required: wind_uplift.tie_down_required, fix: worst?.fix ?? null };
  return { cell: ROBOT_CELL, members, connections, waam_nodes, weld_seams, wind_uplift, summary };
}
export const robotSummary = (doc: DesignDoc): RobotSummary => robotAnalysis(doc).summary;
