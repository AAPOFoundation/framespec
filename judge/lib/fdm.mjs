// Independent force-density method. Each branch contributes q * [[1,-1],[-1,1]]
// to the graph Laplacian. Eliminating fixed nodes leaves A x = p + sum(q x_fixed).
// For any nonzero free vector v, v^T A v = sum q(v_a-v_b)^2 > 0 when the
// connected net reaches a support. Natural grid ordering gives bandwidth <= nv+1;
// band Cholesky avoids allocating a dense 3844 by 3844 matrix at the contract limit.
const EDGES = ['u0', 'u1', 'v0', 'v1'], CORNERS = ['u0v0', 'u1v0', 'u0v1', 'u1v1'];
const positive = x => Number.isFinite(x) && x > 0;
export function fdmInputs(s) {
  if (!s || !Array.isArray(s.plan?.size_m) || s.plan.size_m.length !== 2 || !s.plan.size_m.every(positive)) throw Error('plan.size_m needs two positive finite dimensions');
  if (!Array.isArray(s.grid) || s.grid.length !== 2 || !s.grid.every(n => Number.isInteger(n) && n >= 2 && n <= 61)) throw Error('grid needs two integer cell counts from 2 to 61');
  if (!Array.isArray(s.q_ratio) || s.q_ratio.length !== 2 || !s.q_ratio.every(positive)) throw Error('q_ratio needs two positive finite densities');
  if (!positive(s.edge_q_ratio ?? 1) || !positive(s.load_kpa) || !positive(s.rise_m)) throw Error('edge density, load and rise must be positive and finite');
  const validSet = (a, choices) => Array.isArray(a) && a.every(v => choices.includes(v)) && new Set(a).size === a.length;
  if (!validSet(s.supports?.edges, EDGES) || !validSet(s.supports?.corners, CORNERS)) throw Error('supports must be sets of named edges and corners');
  const [nu, nv] = s.grid, supported = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const sides = [i === 0, i === nu, j === 0, j === nv];
    const corner = (i === 0 || i === nu) && (j === 0 || j === nv) ? `u${i === 0 ? 0 : 1}v${j === 0 ? 0 : 1}` : '';
    supported.push(EDGES.some((e, k) => sides[k] && s.supports.edges.includes(e)) || s.supports.corners.includes(corner));
  }
  // With zero horizontal load, every free plan coordinate is a weighted mean
  // of fixed coordinates. Collinear supports force the entire net onto a line.
  // Integer grid coordinates give an exact rank-2 test, independent of scale.
  const held=supported.flatMap((yes,k)=>yes?[[Math.floor(k/(nv+1)),k%(nv+1)]]:[]);
  if(held.length<3)throw Error('at least three noncollinear supported nodes are required');
  const [a,b]=held;
  if(!held.some(c=>(b[0]-a[0])*(c[1]-a[1])!==(b[1]-a[1])*(c[0]-a[0])))throw Error('supported nodes must not all be collinear in plan');
  return supported;
}

// Solve a supported positive graph, also used by the dedicated chain oracle.
export function solveForceGraph(start, fixed, branches, loads) {
  const count = start.length;
  if (fixed.length !== count || loads.length !== count) throw Error('graph dimensions disagree');
  const free = [], index = new Int32Array(count).fill(-1);
  for (let i = 0; i < count; i++) if (!fixed[i]) { index[i] = free.length; free.push(i); }
  if (!free.length) throw Error('the net has no free nodes');
  let width = 0; const neighbours = Array.from({ length: count }, () => []);
  for (const [a, b, q] of branches) {
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= count || b >= count || a === b || !positive(q)) throw Error('invalid branch');
    neighbours[a].push(b); neighbours[b].push(a);
    if (index[a] >= 0 && index[b] >= 0) width = Math.max(width, Math.abs(index[a] - index[b]));
  }
  const reached = new Set(), pending = [];
  fixed.forEach((held, i) => { if (held) { reached.add(i); pending.push(i); } });
  for (let k = 0; k < pending.length; k++) for (const j of neighbours[pending[k]]) if (!reached.has(j)) { reached.add(j); pending.push(j); }
  if (free.some(i => !reached.has(i))) throw Error('free network is not connected to a support');
  const n = free.length, a = Array.from({ length: n }, () => new Float64Array(width + 1));
  const rhs = free.map(k => Float64Array.from(loads[k]));
  for (const [u, v, q] of branches) {
    const i = index[u], j = index[v];
    if (i >= 0) { a[i][0] += q; if (j < 0) for (let c = 0; c < 3; c++) rhs[i][c] += q * start[v][c]; }
    if (j >= 0) { a[j][0] += q; if (i < 0) for (let c = 0; c < 3; c++) rhs[j][c] += q * start[u][c]; }
    if (i >= 0 && j >= 0) a[Math.max(i, j)][Math.abs(i - j)] -= q;
  }
  // A = L L^T. Store L_ij at a[i][i-j]; only the intersecting bands contribute.
  for (let i = 0; i < n; i++) for (let j = Math.max(0, i - width); j <= i; j++) {
    let v = a[i][i - j];
    for (let k = Math.max(0, i - width, j - width); k < j; k++) v -= a[i][i - k] * a[j][j - k];
    if (i === j) { if (!positive(v)) throw Error('free network is not connected to a support or is numerically singular'); a[i][0] = Math.sqrt(v); }
    else a[i][i - j] = v / a[j][0];
  }
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
    for (let j = Math.max(0, i - width); j < i; j++) rhs[i][c] -= a[i][i - j] * rhs[j][c];
    rhs[i][c] /= a[i][0];
  }
  for (let i = n - 1; i >= 0; i--) for (let c = 0; c < 3; c++) {
    for (let j = i + 1; j <= Math.min(n - 1, i + width); j++) rhs[i][c] -= a[j][j - i] * rhs[j][c];
    rhs[i][c] /= a[i][0];
  }
  const points = start.map((p, k) => fixed[k] ? [...p] : Array.from(rhs[index[k]]));
  if (!points.every(p => p.length === 3 && p.every(Number.isFinite))) throw Error('nonfinite equilibrium solution');
  return points;
}

export function equilibriumResidual(points, fixed, branches, loads, scale = 1) {
  const residuals = loads.map(p => p.map(x => -x));
  for (const [a, b, q] of branches) for (let c = 0; c < 3; c++) {
    const f = q * scale * (points[a][c] - points[b][c]);
    residuals[a][c] += f; residuals[b][c] -= f;
  }
  return Math.max(0, ...residuals.filter((_, i) => !fixed[i]).map(p => Math.hypot(...p)));
}

export function solveFdm(s) {
  const fixed = fdmInputs(s), [nu, nv] = s.grid, [x, y] = s.plan.size_m;
  const points = [], loads = [], branches = [], cell = x / nu * (y / nv), node = (i, j) => i * (nv + 1) + j;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    points.push([i * x / nu, j * y / nv, 0]);
    loads.push([0, 0, s.load_kpa * cell * (i === 0 || i === nu ? 0.5 : 1) * (j === 0 || j === nv ? 0.5 : 1)]);
    const edgeU = j === 0 ? 'v0' : j === nv ? 'v1' : null;
    const edgeV = i === 0 ? 'u0' : i === nu ? 'u1' : null;
    const ratio = edge => edge && !s.supports.edges.includes(edge) ? s.edge_q_ratio ?? 1 : 1;
    if (i < nu) branches.push([node(i, j), node(i + 1, j), s.q_ratio[0] * ratio(edgeU)]);
    if (j < nv) branches.push([node(i, j), node(i, j + 1), s.q_ratio[1] * ratio(edgeV)]);
  }
  const raw = solveForceGraph(points, fixed, branches, loads), maximum = Math.max(...raw.map(p => p[2]));
  const q_scale = maximum / s.rise_m;
  if (!positive(q_scale)) throw Error('load and densities cannot resolve the requested rise');
  // Scaling q leaves x,y unchanged (their fixed-coordinate RHS scales too), and divides z.
  const net = raw.map(p => [p[0], p[1], p[2] / q_scale]);
  const max_equilibrium_residual_kn = equilibriumResidual(net, fixed, branches, loads, q_scale);
  if (!Number.isFinite(max_equilibrium_residual_kn)) throw Error('nonfinite equilibrium residual');
  return { points: net, raw, fixed, branches, loads, q_scale, max_equilibrium_residual_kn };
}
