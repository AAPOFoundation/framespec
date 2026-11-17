import type { Connection, Member, Point3 } from '../../model.ts';
import type { Frame } from './types.ts';
import { member, pathLength } from './geometry.ts';
import { recordNodes } from './node.ts';
import type { Dimensions } from './node.ts';
import { CAGE_PANEL_CEILING, CageOverBudget, CALL_LIMIT_S, cageFloorSeconds, tenths } from '../../budget.ts';

/**
 * Frame of a `cage` surface (contract: .agent-work/pkg-fs-mvp/cage-contract.md, section 6). Every edge of the cage joins a class of opposite edges, and every
 * edge of one class is cut into the same number of cells at parameters k / n, so a line that leaves one face at an edge enters its neighbour at the same point.
 * The ribs and purlins are those lines; the panels (modules/panels/cage.ts) are their cells, so panel corners and frame lines coincide by construction.
 */
export type CageData = { vertices: Point3[]; faces: { id: string; v: number[] }[]; sharp: [number, number][] };
/** What the module takes from the cage module (get('cage').api and its `cage.point` probe): the cage of a surface's inputs, and the limit point of a face at (s, t). */
export type CageDeps = { cage(surface: unknown): CageData; point(surface: unknown, face: string, at: [number, number]): Point3 };
/** A cell the panels cannot accept at the counts tried: `dir` is the direction the cell is longer in, `s` along the face's first edge. */
export type CellFailure = { dir: 's' | 't'; why: 'tolerance' | 'sheet' };
export type CageOptions = { stock_length_m?: number; check?: (face: number, na: number, nb: number) => CellFailure[]; ceiling?: number };
export type CageLayout = { faces: [number, number][]; classes: { n: number; r: number }[]; classOf: [number, number][]; rib_m: number; cell_m: number };

/**
 * A cage's panel count is limited by the time of the call that scores it, not by a fixed number (fs-fix21: the cap of 400 panels went; a cage of 336 to 1,500 panels takes 3 to 35 s to score and the reply and the
 * exports stay small, .agent-work/fix21). Layout cannot know the members, so it stops only at CAGE_PANEL_CEILING, the count past which no cage fits the call limit; the tools estimate the built design
 * from its members (budget.ts `cageSeconds`) and name a change that was built and estimated again.
 */
const BIG = 2097152, STEPS = 120, MAX_BAYS = 64;
const edgeKey = (a: number, b: number) => (a < b ? a * BIG + b : b * BIG + a);
/** The face parameters (s, t) at x along edge k of a face, counted from the vertex at cycle position k. */
const onEdge = (k: number, x: number): [number, number] => (k === 0 ? [x, 0] : k === 1 ? [1, x] : k === 2 ? [1 - x, 1] : [0, 1 - x]);

type Edge = { a: number; b: number; on: { f: number; k: number }[] };
function topology(cage: CageData) {
  const edges = new Map<number, Edge>(), parent = new Map<number, number>();
  const find = (x: number): number => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  cage.faces.forEach((face, f) => face.v.forEach((a, k) => {
    const b = face.v[(k + 1) % 4]!, key = edgeKey(a, b);
    if (!edges.has(key)) { edges.set(key, { a: Math.min(a, b), b: Math.max(a, b), on: [] }); parent.set(key, key); }
    edges.get(key)!.on.push({ f, k });
  }));
  const keyOf = (f: number, k: number) => edgeKey(cage.faces[f]!.v[k]!, cage.faces[f]!.v[(k + 1) % 4]!);
  cage.faces.forEach((_, f) => { for (const k of [0, 1]) { const x = find(keyOf(f, k)), y = find(keyOf(f, k + 2)); if (x !== y) parent.set(x, y); } });
  const ids = new Map<number, number>();
  for (const key of [...edges.keys()].sort((x, y) => x - y)) { const r = find(key); if (!ids.has(r)) ids.set(r, ids.size); }
  const classOf = (key: number) => ids.get(find(key))!;
  return { edges, keyOf, classOf, count: ids.size };
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
/** Largest cell, in metres, when a curve with cumulative lengths `cum` at STEPS + 1 equal parameters is cut into n equal-parameter cells. */
function widest(cum: number[], n: number): number {
  const at = (x: number) => { const p = x * STEPS, i = Math.min(STEPS - 1, Math.floor(p + 1e-9)); return cum[i]! + (cum[i + 1]! - cum[i]!) * (p - i); };
  let worst = 0;
  for (let k = 0; k < n; k++) worst = Math.max(worst, at((k + 1) / n) - at(k / n));
  return worst;
}

/** How far past the ceiling a refusal follows the refinement to find the count (the cells of each pass are checked once and kept, about 0.3 s of core time for the first 400). */
const CEILING_PROBE_FACTOR = 1.25;
/** What the refinement of a layout asked for, by the cell test that asked: tolerance or sheet (one count per edge class and round). */
type Governed = { tolerance: number; sheet: number };
/** Carries the layout's refinement on without the ceiling, on a copy of the class counts, until no cell fails or the count passes `ceiling`. */
function settle(classOf: [number, number][], classes: { n: number; r: number }[], memo: Map<string, CellFailure[]>, check: CageOptions['check'], ceiling: number, by: Governed): { total: number; more: boolean } {
  const n = classes.map(c => c.n);
  for (let round = 0; round < 400; round++) {
    const total = classOf.reduce((sum, [c0, c1]) => sum + n[c0]! * n[c1]!, 0);
    if (total > ceiling) return { total: ceiling, more: true };
    if (!check) return { total, more: false };
    const bump = new Map<number, 'tolerance' | 'sheet'>();
    classOf.forEach(([c0, c1], f) => {
      const key = `${f}:${n[c0]}:${n[c1]}`;
      if (!memo.has(key)) memo.set(key, check(f, n[c0]!, n[c1]!));
      for (const fail of memo.get(key)!) { const c = fail.dir === 's' ? c0 : c1; if (bump.get(c) !== 'tolerance') bump.set(c, fail.why); }
    });
    if (!bump.size) return { total, more: false };
    for (const [c, why] of bump) { n[c]! += classes[c]!.r; by[why]++; }
  }
  return { total: ceiling, more: true };
}
export function cageLayout(surface: unknown, rules: { rib_spacing_m: number; purlin_spacing_m: number }, deps: CageDeps, options: CageOptions = {}): CageLayout & { cage: CageData } {
  const cage = deps.cage(surface), topo = topology(cage), P = (f: number, s: number, t: number) => deps.point(surface, cage.faces[f]!.id, [clamp(s), clamp(t)]);
  // Widths are measured on the limit surface along every edge of a class and the mid-line of each face parallel to it.
  const curves: number[][][] = Array.from({ length: topo.count }, () => []);
  const lengths = (at: (x: number) => Point3): number[] => {
    const cum = [0]; let last = at(0);
    for (let i = 1; i <= STEPS; i++) { const p = at(i / STEPS); cum.push(cum[i - 1]! + Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2])); last = p; }
    return cum;
  };
  for (const [key, edge] of topo.edges) { const { f, k } = edge.on[0]!; curves[topo.classOf(key)]!.push(lengths(x => { const [s, t] = onEdge(k, x); return P(f, s, t); })); }
  const classOf: [number, number][] = cage.faces.map((_, f) => [topo.classOf(topo.keyOf(f, 0)), topo.classOf(topo.keyOf(f, 1))]);
  classOf.forEach(([c0, c1], f) => { curves[c0]!.push(lengths(x => P(f, x, 0.5))); curves[c1]!.push(lengths(x => P(f, 0.5, x))); });
  const { rib_spacing_m: rib, purlin_spacing_m: purlin } = rules;
  const classes = curves.map(list => {
    let r = 1;
    while (r <= MAX_BAYS && Math.max(...list.map(c => widest(c, r))) > rib + 1e-9) r++;
    if (r > MAX_BAYS) throw new Error(`framing.rib_spacing_m: a cage edge line needs more than ${MAX_BAYS} bays at ${rib} m; increase rib_spacing_m or shrink the cage`);
    let n = r;
    while (n <= 4 * MAX_BAYS && Math.max(...list.map(c => widest(c, n))) > purlin + 1e-9) n += r;
    return { n, r };
  });
  const ceiling = options.ceiling ?? CAGE_PANEL_CEILING, memo = new Map<string, CellFailure[]>(), spacingCounts = classes.map(c => c.n);
  for (let round = 0; round < 400; round++) {
    const total = classOf.reduce((sum, [c0, c1]) => sum + classes[c0]!.n * classes[c1]!.n, 0);
    if (total > ceiling) {
      // One count (fs-fix19, review s15 finding 1: the same design named 504 panels at one call and 736 at another, each the count of the round the ceiling was first passed): the refinement is
      // carried on, on a copy, to the count these spacings, the tolerance and the sheet need, or to CEILING_PROBE_FACTOR times the ceiling, where it is named "at least".
      const by: Governed = { tolerance: 0, sheet: 0 }, spacingPanels = classOf.reduce((sum, [c0, c1]) => sum + spacingCounts[c0]! * spacingCounts[c1]!, 0);
      const settled = settle(classOf, classes, memo, options.check, Math.round(ceiling * CEILING_PROBE_FACTOR), by), m = (x: number) => Number(x.toPrecision(3));
      const where = rib === purlin ? `bays of ${m(rib)} m` : `ribs ${m(rib)} m, purlins ${m(purlin)} m`, some = settled.more ? 'at least ' : '';
      const governs = spacingPanels >= ceiling ? 'the spacings alone set' : by.tolerance >= by.sheet ? `the surface tolerance sets (the spacings alone give ${spacingPanels})` : `the sheet sets (the spacings alone give ${spacingPanels})`;
      throw new CageOverBudget(`framing.cage: the spacings, the surface tolerance and the sheet call for ${some}${settled.total} panels (${where}), more than any cage can have and be scored inside the ${CALL_LIMIT_S} s call budget ` +
        `(at least ${tenths(cageFloorSeconds(settled.total))} s); ${governs} the count`, settled.total, settled.more, spacingPanels, by);
    }
    if (!options.check) break;
    const bump = new Set<number>();
    classOf.forEach(([c0, c1], f) => {
      const na = classes[c0]!.n, nb = classes[c1]!.n, key = `${f}:${na}:${nb}`;
      if (!memo.has(key)) memo.set(key, options.check!(f, na, nb));
      for (const fail of memo.get(key)!) bump.add(fail.dir === 's' ? c0 : c1);
    });
    if (!bump.size) break;
    for (const c of bump) classes[c]!.n += classes[c]!.r;
  }
  const faces = classOf.map(([c0, c1]) => [classes[c0]!.n, classes[c1]!.n] as [number, number]);
  return { cage, faces, classes, classOf, rib_m: Math.max(0, ...classes.map((c, i) => Math.max(...curves[i]!.map(w => widest(w, c.r))))), cell_m: Math.max(0, ...classes.map((c, i) => Math.max(...curves[i]!.map(w => widest(w, c.n))))) };
}

/** A node of the frame is named by what it lies on (a cage vertex, a lattice point of an edge, or of a face), so two faces that meet at it name it alike. */
const edgeNode = (a: number, b: number, k: number, n: number) => (k === 0 ? `v${a}` : k === n ? `v${b}` : `e${Math.min(a, b)}-${Math.max(a, b)}:${a < b ? k : n - k}`);
function faceNode(cage: CageData, f: number, i: number, j: number, na: number, nb: number): string {
  const v = cage.faces[f]!.v;
  if (j === 0) return edgeNode(v[0]!, v[1]!, i, na);
  if (i === na) return edgeNode(v[1]!, v[2]!, j, nb);
  if (j === nb) return edgeNode(v[2]!, v[3]!, na - i, na);
  if (i === 0) return edgeNode(v[3]!, v[0]!, nb - j, nb);
  return `f${f}:${i},${j}`;
}

type Mass = { rib_kg_m: number; purlin_kg_m: number };
export function cageFrame(surface: unknown, rules: { rib_section: string; purlin_section: string; rib_spacing_m: number; purlin_spacing_m: number; supports?: 'low' | 'perimeter' },
  deps: CageDeps, mass: Mass, stock_m: number, options: CageOptions = {}, sections: Map<string, Dimensions> = new Map()): Frame {
  const layout = cageLayout(surface, rules, deps, options), { cage, faces, classes, classOf } = layout, topo = topology(cage);
  const boundary = [...topo.edges.values()].filter(e => e.on.length === 1);
  if (rules.supports === 'perimeter' && !boundary.length) throw new Error('framing.supports: perimeter needs an opening and this cage is closed; use low');
  const P = (f: number, s: number, t: number) => deps.point(surface, cage.faces[f]!.id, [clamp(s), clamp(t)]);
  const members: Member[] = [], nodes = new Map<string, { at: Point3; ids: Set<string> }>(), edgeNodes = new Map<string, string[]>();
  let ribs = 0, purlins = 0;
  /** One line of n cells, four path steps to the cell: split into pieces of at most the stock length at cell boundaries (a splice is a connection). */
  const line = (id: string, role: 'rib' | 'purlin', path: Point3[], keys: string[], extra: Partial<Member>) => {
    const n = keys.length - 1, cum = [0];
    for (let k = 1; k <= n; k++) cum.push(cum[k - 1]! + pathLength(path.slice(4 * (k - 1), 4 * k + 1)));
    let cuts = [0, n];
    for (let pieces = Math.max(1, Math.ceil(cum[n]! / stock_m - 1e-9)); pieces <= n; pieces++) {
      const at = [0, ...Array.from({ length: pieces - 1 }, (_, p) => { const target = cum[n]! * (p + 1) / pieces; return cum.reduce((best, c, k) => (Math.abs(c - target) < Math.abs(cum[best]! - target) ? k : best), 0); }), n];
      if (at.every((k, p) => p === 0 || (k > at[p - 1]! && cum[k]! - cum[at[p - 1]!]! <= stock_m + 1e-9))) { cuts = at; break; }
    }
    cuts.slice(1).forEach((hi, p) => {
      const lo = cuts[p]!, part = path.slice(4 * lo, 4 * hi + 1), name = cuts.length > 2 ? `${id}-s${p + 1}` : id;
      const m = { ...member(name, role, role === 'rib' ? rules.rib_section : rules.purlin_section, role === 'rib' ? mass.rib_kg_m : mass.purlin_kg_m,
        { shape: 'spline', start: part[0]!, end: part.at(-1)!, path: part }), ...extra };
      members.push(m);
      for (let k = lo; k <= hi; k++) {
        const node = nodes.get(keys[k]!) ?? (nodes.set(keys[k]!, { at: path[4 * k]!, ids: new Set() }), nodes.get(keys[k]!)!);
        node.ids.add(name);
      }
    });
    if (role === 'rib') ribs++; else purlins++;
  };
  // One member per cage edge, from its lower vertex to its higher, evaluated on the first face that holds it.
  for (const key of [...topo.edges.keys()].sort((x, y) => x - y)) {
    const edge = topo.edges.get(key)!, { f, k } = edge.on[0]!, c = classes[topo.classOf(key)]!, n = c.n, v = cage.faces[f]!.v, forward = v[k] === edge.a, steps = 4 * n;
    const path = Array.from({ length: steps + 1 }, (_, q) => { const [s, t] = onEdge(k, (forward ? q : steps - q) / steps); return P(f, s, t); });
    const keys = Array.from({ length: n + 1 }, (_, i) => edgeNode(edge.a, edge.b, i, n));
    line(`E${edge.a}-${edge.b}`, 'rib', path, keys, { edge: [edge.a, edge.b] });
    if (edge.on.length === 1) edgeNodes.set(`${edge.a}-${edge.b}`, keys);
  }
  // Interior lines: those along s at t = j / nb cut the edges of class c1, those along t at s = i / na the edges of class c0; a line is a rib where its index
  // is a multiple of n / r of that class (which includes both face edges) and a purlin elsewhere.
  cage.faces.forEach((face, f) => {
    const [na, nb] = faces[f]!, [c0, c1] = classOf[f]!;
    for (let j = 1; j < nb; j++) {
      const path = Array.from({ length: 4 * na + 1 }, (_, q) => P(f, q / (4 * na), j / nb)), keys = Array.from({ length: na + 1 }, (_, i) => faceNode(cage, f, i, j, na, nb));
      line(`${face.id}:s${j}`, j % (classes[c1]!.n / classes[c1]!.r) === 0 ? 'rib' : 'purlin', path, keys, { face: face.id, line: { dir: 's', at: j / nb } });
    }
    for (let i = 1; i < na; i++) {
      const path = Array.from({ length: 4 * nb + 1 }, (_, q) => P(f, i / na, q / (4 * nb))), keys = Array.from({ length: nb + 1 }, (_, j) => faceNode(cage, f, i, j, na, nb));
      line(`${face.id}:t${i}`, i % (classes[c0]!.n / classes[c0]!.r) === 0 ? 'rib' : 'purlin', path, keys, { face: face.id, line: { dir: 't', at: i / na } });
    }
  });
  const connections: Connection[] = [];
  for (const { at, ids } of nodes.values()) if (ids.size > 1) connections.push({ id: `connection-${connections.length + 1}`, members: [...ids].sort(), at, type: 'unresolved' });
  // Supports: `low` holds every node within 0.05 m of the lowest node, on an open cage and a closed one alike; `perimeter` every node on the boundary loop that holds the lowest boundary point.
  const supports: { at: Point3 }[] = [];
  if (rules.supports === 'perimeter') {
    const loop = new Map<number, number>(), root = (x: number): number => { while (loop.get(x) !== x) x = loop.get(x)!; return x; };
    for (const e of boundary) { for (const v of [e.a, e.b]) if (!loop.has(v)) loop.set(v, v); loop.set(root(e.a), root(e.b)); }
    const lowest = boundary.flatMap(e => edgeNodes.get(`${e.a}-${e.b}`)!.map(key => ({ e, z: nodes.get(key)!.at[2] }))).reduce((best, x) => (x.z < best.z ? x : best)), chosen = root(lowest.e.a);
    const seen = new Set<string>();
    for (const e of boundary) if (root(e.a) === chosen) for (const key of edgeNodes.get(`${e.a}-${e.b}`)!) if (!seen.has(key)) { seen.add(key); supports.push({ at: nodes.get(key)!.at }); }
  } else {
    const low = Math.min(...[...nodes.values()].map(x => x.at[2]));
    for (const { at } of nodes.values()) if (at[2] <= low + 0.05 + 1e-9) supports.push({ at });
  }
  // Joints at which two members leave each other under 60 degrees carry a `node` record (node.ts); the members stay whole.
  const notes = [`Cage frame: ${classes.length} edge classes; lines meet at every cage edge and cell corner; all free paths require engineer approval.`,
    `Cage supports: ${rules.supports ?? 'low'}; ${rules.supports === 'perimeter' ? 'the boundary loop that holds the lowest boundary point' : 'nodes within 0.05 m of the lowest node'}.`, ...recordNodes(members, connections, sections)];
  return { rules: { rib_spacing_m: layout.rib_m, purlin_spacing_m: layout.cell_m }, members, supports, connections, counts: { ribs, rafters: 0, purlin_lines: purlins }, notes,
    layout: { u_start: 0, u_end: 1, crowns: [], cage_cells: faces } };
}
