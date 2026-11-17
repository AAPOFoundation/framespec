import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModules } from '../src/registry.ts';
import { buildDoc } from '../src/design.ts';
import type { DesignDoc, Member, Panel, Point3 } from '../src/model.ts';
import { CAGE_PANEL_CEILING } from '../src/budget.ts';

// Frame and panels of a cage (contract: .agent-work/pkg-fs-mvp/cage-contract.md, section 6), checked from the geometry alone: no judge code and no scoring.
const reg = await loadModules(), cageModule = reg.get('cage'), probe = cageModule.probes!;
const SECTIONS = { rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0' }, FRAME = { ...SECTIONS, rib_spacing_m: 3, purlin_spacing_m: 1.5 }, SHEET = { sheet: 'AL5005-3.0-1500x3000' };
const OPEN = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1], remove: ['bottom-*'] }, TORUS = { kind: 'cage', torus_m: [4, 1], divisions: [6, 4] };
type Spline = Extract<Member, { shape: 'spline' }>;
type Built = DesignDoc & { frame: { layout: { cage_cells: [number, number][] } } };
const build = (surface: object, frame: object | null = FRAME, panels: object | null = SHEET, registry = reg) =>
  buildDoc({ id: 'c', profile: 'robotic-forming', surface, ...(frame ? { frame } : {}), ...(panels ? { panels } : {}) } as never, registry) as Built;
const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const point = (surface: object, face: string, at: number[]) => probe['cage.point']!({ surface, face, at }) as Point3;
const corners = (p: Panel): Point3[] => (p as Extract<Panel, { kind: 'double' }>).grid ? [(p as any).grid[0][0], (p as any).grid[4][0], (p as any).grid[4][4], (p as any).grid[0][4]] : (p as any).corners;
const length = (path: Point3[]) => path.slice(1).reduce((n, p, i) => n + dist(path[i]!, p), 0);
const open = build(OPEN), torus = build(TORUS);
/** The panel edges with no neighbour: an edge matches another panel's edge with the same two ends. */
function unmatched(doc: DesignDoc) {
  const edges = doc.panels.items.flatMap(p => { const c = corners(p); return c.map((a, k) => ({ id: p.id, a, b: c[(k + 1) % 4]! })); });
  return edges.filter(e => !edges.some(f => f.id !== e.id && ((dist(e.a, f.a) < 1e-9 && dist(e.b, f.b) < 1e-9) || (dist(e.a, f.b) < 1e-9 && dist(e.b, f.a) < 1e-9))));
}

test('a cage is framed and panelled by one layout: counts repeat exactly, and the cells of every face tile its parameter square', async () => {
  const again = build(OPEN, FRAME, SHEET, await loadModules());
  assert.equal(JSON.stringify(again.frame), JSON.stringify(open.frame)); assert.equal(JSON.stringify(again.panels), JSON.stringify(open.panels));
  const area = new Map<string, number>(), cells = open.frame.layout.cage_cells;
  for (const p of open.panels.items) { const [u0, v0, u1, v1] = p.uv!; area.set(p.face!, (area.get(p.face!) ?? 0) + (u1 - u0) * (v1 - v0)); }
  assert.equal(area.size, 16); for (const a of area.values()) assert.ok(Math.abs(a - 1) < 1e-9);
  assert.equal(open.panels.items.length, cells.reduce((n, [a, b]) => n + a * b, 0));
  assert.deepEqual(open.frame.counts, { ribs: open.frame.members.filter(m => m.role === 'rib').length, rafters: 0, purlin_lines: open.frame.members.filter(m => m.role === 'purlin').length });
});

test('spacings are upper limits: every cell of a line, and every bay between ribs on an edge or a mid-line, is within them', () => {
  const { cage } = cageModule.api!.build(OPEN), role = new Map(open.frame.members.map(m => [m.id, m.role])), rules = open.frame.rules as { rib_spacing_m: number; purlin_spacing_m: number };
  assert.ok(rules.rib_spacing_m <= FRAME.rib_spacing_m && rules.purlin_spacing_m <= FRAME.purlin_spacing_m);
  for (const m of open.frame.members) {
    assert.equal(m.shape, 'spline'); assert.equal(m.approval, 'engineer');
    const path = (m as Spline).path;
    for (let k = 0; k < (path.length - 1) / 4; k++) assert.ok(length(path.slice(4 * k, 4 * k + 5)) <= FRAME.purlin_spacing_m + 1e-9, `${m.id} cell ${k}`);
  }
  cage.faces.forEach((face, f) => (['s', 't'] as const).forEach(dir => {
    const [na, nb] = open.frame.layout.cage_cells[f]!, n = dir === 's' ? nb : na;
    const ribs = [0, ...open.frame.members.filter(m => m.face === face.id && m.line?.dir === dir && m.role === 'rib').map(m => Math.round(m.line!.at * n)), n].sort((a, b) => a - b);
    for (const across of [0, 0.5]) for (let i = 1; i < ribs.length; i++) {
      const bay = Array.from({ length: 65 }, (_, q) => { const x = (ribs[i - 1]! + (ribs[i]! - ribs[i - 1]!) * q / 64) / n; return point(OPEN, face.id, dir === 's' ? [across, x] : [x, across]); });
      assert.ok(length(bay) <= FRAME.rib_spacing_m + 1e-3, `${face.id} ${dir} ${ribs[i - 1]}..${ribs[i]}: ${length(bay)}`);
    }
  }));
  assert.ok(role.size === open.frame.members.length);
});

test('the corners of the panels of two faces that share an edge are the same points on that edge, to 1e-9 m', () => {
  const { cage } = cageModule.api!.build(OPEN), edges = new Map<string, { face: string; k: number }[]>();
  cage.faces.forEach(f => f.v.forEach((a, k) => { const key = [a, f.v[(k + 1) % 4]!].sort((x, y) => x - y).join('-'); edges.set(key, [...(edges.get(key) ?? []), { face: f.id, k }]); }));
  // a corner (s, t) of a panel lies on edge k of its face when t = 0 (edge 0), s = 1 (1), t = 1 (2) or s = 0 (3)
  const on = (face: string, k: number) => open.panels.items.filter(p => p.face === face).flatMap(p => corners(p).filter((_, c) => { const [u0, v0, u1, v1] = p.uv!, [s, t] = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]][c]!; return [t === 0, s === 1, t === 1, s === 0][k]!; }));
  const shared = [...edges.values()].filter(l => l.length === 2);
  assert.ok(shared.length > 20);
  for (const [a, b] of shared) {
    const pa = on(a!.face, a!.k), pb = on(b!.face, b!.k);
    assert.ok(pa.length >= 4 && pa.length === pb.length, `${a!.face} ${b!.face}`);
    for (const p of pa) assert.ok(pb.some(q => dist(p, q) < 1e-9), `${a!.face} corner ${p} has no twin on ${b!.face}`);
  }
});

test('a closed torus has no unmatched panel edge, and a box with one opening has exactly that opening unmatched', () => {
  assert.equal(torus.panels.items.length, 288); assert.equal(unmatched(torus).length, 0);
  const gaps = unmatched(open), loop = (cageModule.api!.measure(OPEN) as { opening_loops: { length_m: number }[] }).opening_loops[0]!.length_m;
  assert.ok(gaps.length > 0);
  for (const e of gaps) assert.ok(Math.abs(e.a[2]) < 1e-9 && Math.abs(e.b[2]) < 1e-9, `${e.id} is off the opening`);
  const total = gaps.reduce((n, e) => n + dist(e.a, e.b), 0);
  assert.ok(Math.abs(total - loop) / loop < 0.02, `${total} against ${loop}`);
});

test('supports: low holds every node within 0.05 m of the lowest, perimeter the loop with the lowest point and is refused on a closed cage', () => {
  const nodes = (d: DesignDoc) => [...d.connections.map(c => c.at), ...d.frame.members.flatMap(m => [m.start, m.end])];
  for (const d of [open, torus]) {
    const low = Math.min(...nodes(d).map(p => p[2])), held = d.frame.supports.map(s => s.at);
    assert.ok(held.length > 4 && held.every(p => p[2] <= low + 0.05 + 1e-9));
    assert.equal(held.length, new Set(nodes(d).filter(p => p[2] <= low + 0.05 + 1e-9).map(p => p.map(x => (Math.round(x * 1e6) / 1e6 + 0).toFixed(6)).join())).size);
  }
  const rim = build(OPEN, { ...FRAME, supports: 'perimeter' });
  assert.ok(rim.frame.supports.length > 4 && rim.frame.supports.every(s => Math.abs(s.at[2]) < 1e-9));
  assert.throws(() => build(TORUS, { ...FRAME, supports: 'perimeter' }), /^Error: framing\.supports: perimeter needs an opening and this cage is closed; use low$/);
  // a skylight is never a support: the loop that holds the lowest boundary point is the base
  const roof = build({ kind: 'cage', box_m: [6, 6, 4], divisions: [3, 3, 2], remove: ['bottom-*', 'top-1-1'] }, { ...FRAME, supports: 'perimeter' }, null);
  assert.ok(roof.frame.supports.length > 4 && roof.frame.supports.every(s => Math.abs(s.at[2]) < 1e-9));
});

test('every line is a member on the limit surface with its face and line (or its cage edge); a vertex of n edges joins n members', () => {
  const { cage } = cageModule.api!.build(OPEN), byId = new Map(open.frame.members.map(m => [m.id, m as Spline]));
  for (const m of open.frame.members as Spline[]) {
    assert.ok(m.edge ? m.face === undefined && m.edge[0] < m.edge[1] && m.id === `E${m.edge[0]}-${m.edge[1]}` : m.face !== undefined && ['s', 't'].includes(m.line!.dir));
    if (m.face) m.path.forEach((p, q) => assert.ok(dist(p, point(OPEN, m.face!, m.line!.dir === 's' ? [q / (m.path.length - 1), m.line!.at] : [m.line!.at, q / (m.path.length - 1)])) < 1e-9));
    assert.ok(Math.abs(m.length_m - length(m.path)) < 1e-9);
  }
  const around = new Map<number, Set<number>>();
  for (const f of cage.faces) f.v.forEach((a, k) => around.set(a, (around.get(a) ?? new Set()).add(f.v[(k + 1) % 4]!).add(f.v[(k + 3) % 4]!)));
  for (const [v, ends] of around) {
    const at = (probe['cage.vertex']!({ surface: OPEN, vertex: v }) as { p: Point3 }).p, joint = open.connections.find(c => dist(c.at, at) < 1e-9)!;
    assert.equal(joint.members.length, ends.size, `vertex ${v}`); assert.ok(joint.members.every(id => byId.get(id)!.edge));
  }
  for (const c of open.connections) { assert.ok(c.members.length >= 2 && c.type === 'unresolved'); for (const id of c.members) assert.ok(byId.get(id)!.path.some(p => dist(p, c.at) < 1e-9)); }
});

test('a line longer than the stock length is cut at cell boundaries into pieces, each a member, spliced by a connection', () => {
  const frame = reg.get('framing').api!.frame({ kind: 'cage', box_m: [30, 4, 3], divisions: [2, 1, 1] }, { ...FRAME, rib_spacing_m: 6, purlin_spacing_m: 6 }, { stock_length_m: 6 });
  const pieces: Member[] = frame.members.filter((m: Member) => /-s\d+$/.test(m.id));
  assert.ok(pieces.length > 4); assert.ok(frame.members.every((m: Member) => m.length_m <= 6 + 1e-9));
  for (const id of new Set(pieces.map(m => m.id.replace(/-s\d+$/, '')))) {
    const parts = pieces.filter(m => m.id.startsWith(`${id}-s`)).sort((a, b) => (a.id < b.id ? -1 : 1));
    for (let i = 1; i < parts.length; i++) assert.ok(frame.connections.some((c: { members: string[] }) => c.members.includes(parts[i - 1]!.id) && c.members.includes(parts[i]!.id)), `${id} splice ${i}`);
  }
});

test('cage panels fit the sheet in one orientation and stand within the surface tolerance at the middle of grid cells; no panel is rationalised', () => {
  const usable = [1.5 - 0.04, 3 - 0.04];
  for (const [d, surface] of [[open, OPEN], [torus, TORUS]] as const) for (const p of d.panels.items) {
    assert.equal(p.kind, 'double'); assert.ok(p.process === undefined && (p as { mould?: unknown }).mould === undefined);
    const [w, l] = [p.developed.width_m, p.developed.length_m].sort((a, b) => a - b); assert.ok(w <= usable[0]! + 1e-9 && l <= usable[1]! + 1e-9, p.id);
    const g = (p as Extract<Panel, { kind: 'double' }>).grid, [u0, v0, u1, v1] = p.uv!;
    assert.equal(g.length, 5); assert.ok(g.every(row => row.length === 5));
    for (const [i, j] of [[0, 0], [1, 2], [3, 3]] as const) {
      const mid = [0, 1, 2].map(k => (g[i]![j]![k]! + g[i + 1]![j]![k]! + g[i + 1]![j + 1]![k]! + g[i]![j + 1]![k]!) / 4) as Point3;
      assert.ok(dist(mid, point(surface, p.face!, [u0 + (u1 - u0) * (i + 0.5) / 4, v0 + (v1 - v0) * (j + 0.5) / 4])) < 0.006, `${p.id} cell ${i},${j}`);
    }
  }
  assert.equal(reg.get('rationalise').api!.report(open.panels), null);
});

test('a frame without panels and panels without a frame each build; a sheet can only make the layout finer', () => {
  const frameOnly = build(OPEN, FRAME, null), panelsOnly = build(OPEN, null, SHEET);
  assert.ok(frameOnly.frame.members.length > 50 && frameOnly.panels.items.length === 0 && frameOnly.frame.layout.cage_cells.length === 16);
  assert.ok(panelsOnly.frame.members.length === 0 && panelsOnly.panels.items.length > 50 && panelsOnly.frame.supports.length === 0 && panelsOnly.connections.length === 0);
  frameOnly.frame.layout.cage_cells.forEach(([a, b], f) => { assert.ok(open.frame.layout.cage_cells[f]![0] >= a && open.frame.layout.cage_cells[f]![1] >= b); });
});

test('a cage that needs more panels than any call can score is refused with the figure and what governs it; one the old cap of 400 refused builds', () => {
  // fs-fix21: the box [12, 8, 4] [3, 2, 2] with ribs 3 m and purlins 1.5 m needed 504 or more panels and was refused at 400; it builds now, and its call time is the tools' to estimate.
  const wide = build({ kind: 'cage', box_m: [12, 8, 4], divisions: [3, 2, 2], remove: ['bottom-*'] });
  assert.ok(wide.panels.items.length > 400 && wide.panels.items.length < CAGE_PANEL_CEILING, `${wide.panels.items.length} panels`);
  assert.throws(() => build({ kind: 'cage', box_m: [12, 8, 4], divisions: [3, 2, 2], remove: ['bottom-*'] }, { ...FRAME, rib_spacing_m: 0.3, purlin_spacing_m: 0.3 }),
    /^Error: framing\.cage: the spacings, the surface tolerance and the sheet call for (at least )?\d+ panels \(bays of 0\.3 m\), more than any cage can have and be scored inside the 20 s call budget \(at least [\d.]+ s\); the spacings alone set the count/);
  assert.throws(() => build(OPEN, { ...FRAME, rib_spacing_m: 0.1 }), /^Error: framing\.rib_spacing_m: use a finite spacing in the range 0\.3 to 12 m/);
  assert.throws(() => build(OPEN, FRAME, { sheet: 'nothing' }), /panels\.sheet: "nothing" is not in the cladding data/);
});
