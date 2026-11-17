// cases.mjs: a seeded fault is a readable list of edits applied to a known-good base document, so a reviewer can see
// exactly what was broken. Paths are dot-separated with [n] or [*] on arrays, e.g. frame.members[*].section.
//   { op: 'set', path, value }            { op: 'del', path }
//   { op: 'mul', path, by }               { op: 'add', path, by, step? }   (step adds index x step across the matches)
//   { op: 'filter', path, where: {k: v} } { op: 'thin', path, every }      (both act on the array at path)
//   { op: 'bulge', path, by }   (fs-judge24, review s16 v/mut.mjs: path names an n x m grid of points; node (i, j) moves along
//                               the grid's own normal, cross(g[i+1][j] - g[i-1][j], g[i][j+1] - g[i][j-1]) with indices held to
//                               the grid, by `by` x sin(pi i / (n - 1)) x sin(pi j / (m - 1)), so the border stays where it was)
const tokens = path => path.split('.').flatMap(part => { const m = part.match(/^([^\[]*)((?:\[[^\]]+\])*)$/);
  return [...(m[1] ? [m[1]] : []), ...[...m[2].matchAll(/\[([^\]]+)\]/g)].map(x => (x[1] === '*' ? '*' : Number(x[1])))]; });
function targets(root, path) {
  let nodes = [[null, null, root]];
  for (const t of tokens(path)) nodes = nodes.flatMap(([, , value]) => {
    if (value === null || typeof value !== 'object') return [];
    if (t === '*') return (Array.isArray(value) ? value.map((_, i) => i) : Object.keys(value)).map(k => [value, k, value[k]]);
    return [[value, t, value[t]]];
  });
  return nodes;
}
export function applyOps(doc, ops = []) {
  const out = structuredClone(doc);
  for (const o of ops) {
    const hits = targets(out, o.path);
    if (!hits.length) throw Error(`case op ${o.op} ${o.path}: path matches nothing`);
    hits.reverse().forEach(([parent, key, value], i) => {
      const index = hits.length - 1 - i;
      if (o.op === 'set') parent[key] = structuredClone(o.value);
      else if (o.op === 'del') { if (Array.isArray(parent)) parent.splice(key, 1); else delete parent[key]; }
      else if (o.op === 'mul') parent[key] = value * o.by;
      else if (o.op === 'add') parent[key] = value + o.by + index * (o.step ?? 0);
      else if (o.op === 'filter') parent[key] = value.filter(item => Object.entries(o.where).every(([k, v]) => item[k] === v));
      else if (o.op === 'thin') parent[key] = value.filter((_, n) => n % o.every === 0);
      else if (o.op === 'bulge') parent[key] = bulge(value, o.by);
      else throw Error(`unknown case op ${o.op}`);
    });
  }
  return out;
}
function bulge(g, h) {
  const n = g.length, m = g[0].length, sub = (a, b) => a.map((x, k) => x - b[k]);
  const N = g.map((r, i) => r.map((_, j) => { const a = sub(g[Math.min(i + 1, n - 1)][j], g[Math.max(i - 1, 0)][j]), b = sub(g[i][Math.min(j + 1, m - 1)], g[i][Math.max(j - 1, 0)]);
    const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...c); return c.map(x => x * (1 / l)); }));
  return g.map((r, i) => r.map((q, j) => q.map((x, k) => x + N[i][j][k] * (h * Math.sin(Math.PI * i / (n - 1)) * Math.sin(Math.PI * j / (m - 1))))));
}
