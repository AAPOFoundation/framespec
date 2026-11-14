// Independent tensor least-squares fit of the judge's solved equilibrium nodes.
// DESIGN-DOC specifies clamped uniform cubic knots, but no fit size. With n
// cells, n+1 samples determine at most n+1 coefficients: use that finest
// identifiable fit (up to 62, below the contract's 64-control limit). More
// coefficients leave between-node modes unconstrained, exactly the review fault.
// The two-cell exception is the quadratic interpolant elevated to four controls.
// Each direction solves A C ~= P by modified Gram-Schmidt QR: C=R^-1 Q^T P.
// Tensor separation minimises ||Au C Av^T-P||_F. No product code or submitted
// controls/weights participate in this reference. Explicit coarser dimensions
// remain available to manufacture independent least-squares regression fixtures.
function basis(count, t) {
  if (t === 1) return Array.from({ length: count }, (_, i) => +(i === count - 1));
  const knots = [...Array(4).fill(0), ...Array.from({ length: count - 4 }, (_, i) => (i + 1) / (count - 3)), ...Array(4).fill(1)];
  const value = (i, degree) => {
    if (degree === 0) return +(t >= knots[i] && t < knots[i + 1]);
    const a = knots[i + degree] - knots[i], b = knots[i + degree + 1] - knots[i + 1];
    return (a ? (t - knots[i]) / a * value(i, degree - 1) : 0) + (b ? (knots[i + degree + 1] - t) / b * value(i + 1, degree - 1) : 0);
  };
  return Array.from({ length: count }, (_, i) => value(i, 3));
}
function projector(cells, count) {
  if (!Number.isInteger(cells) || cells < 2 || cells > 61 || !Number.isInteger(count) || count < 4 || count > Math.max(4, cells + 1)) throw Error('invalid least-squares fit dimensions');
  // Three nodes determine a quadratic. Its Bernstein coefficients are
  // b0=p0, b1=2*p1-(p0+p2)/2, b2=p2. Degree elevation gives the unique
  // cubic representation without inventing an unconstrained cubic mode.
  if (cells === 2) return ([a, b, c]) => [a, (4*b-c)/3, (4*b-a)/3, c];
  const a = Array.from({ length: cells + 1 }, (_, i) => basis(count, i / cells));
  const q = [], r = Array.from({ length: count }, () => Array(count).fill(0));
  for (let j = 0; j < count; j++) {
    const column = a.map(row => row[j]);
    for (let i = 0; i < j; i++) { r[i][j] = q[i].reduce((sum, x, k) => sum + x * column[k], 0); column.forEach((_, k) => { column[k] -= r[i][j] * q[i][k]; }); }
    r[j][j] = Math.hypot(...column);
    if (!(r[j][j] > 1e-12)) throw Error('least-squares fit is rank deficient');
    q.push(column.map(x => x / r[j][j]));
  }
  return values => {
    const out = q.map(column => column.reduce((sum, x, k) => sum + x * values[k], 0));
    for (let i = count - 1; i >= 0; i--) { for (let j = i + 1; j < count; j++) out[i] -= r[i][j] * out[j]; out[i] /= r[i][i]; }
    return out;
  };
}
export function fitNet(points, grid, controls = grid.map(n => Math.max(4, n + 1))) {
  if (points.length !== (grid[0] + 1) * (grid[1] + 1) || !points.every(p => p.length === 3 && p.every(Number.isFinite))) throw Error('invalid net samples');
  const [nu, nv] = grid, [cu, cv] = controls, alongU = projector(nu, cu), alongV = projector(nv, cv);
  const temp = Array.from({ length: cu }, () => Array.from({ length: nv + 1 }, () => Array(3).fill(0)));
  for (let j = 0; j <= nv; j++) for (let axis = 0; axis < 3; axis++) {
    const c = alongU(Array.from({ length: nu + 1 }, (_, i) => points[i * (nv + 1) + j][axis]));
    c.forEach((x, i) => { temp[i][j][axis] = x; });
  }
  const control = Array.from({ length: cu }, () => Array.from({ length: cv }, () => Array(3).fill(0)));
  for (let i = 0; i < cu; i++) for (let axis = 0; axis < 3; axis++) alongV(temp[i].map(p => p[axis])).forEach((x, j) => { control[i][j][axis] = x; });
  return control;
}
