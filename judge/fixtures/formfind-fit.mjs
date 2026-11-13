// Fixture-only tensor least-squares fit. This is an independent fit of the judge's
// equilibrium nodes, never a product fit or a stored answer. A = QR gives C=R^-1 Q^T P.
import { solveFdm } from '../lib/fdm.mjs';
import { formMeasurements } from '../lib/formfind.mjs';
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
  const a = Array.from({ length: cells + 1 }, (_, i) => basis(count, i / cells));
  const q = [], r = Array.from({ length: count }, () => Array(count).fill(0));
  for (let j = 0; j < count; j++) {
    const column = a.map(row => row[j]);
    for (let i = 0; i < j; i++) { r[i][j] = q[i].reduce((sum, x, k) => sum + x * column[k], 0); column.forEach((_, k) => { column[k] -= r[i][j] * q[i][k]; }); }
    r[j][j] = Math.hypot(...column);
    if (!(r[j][j] > 1e-12)) throw Error('least-squares fixture is rank deficient');
    q.push(column.map(x => x / r[j][j]));
  }
  return values => {
    const out = q.map(column => column.reduce((sum, x, k) => sum + x * values[k], 0));
    for (let i = count - 1; i >= 0; i--) { for (let j = i + 1; j < count; j++) out[i] -= r[i][j] * out[j]; out[i] /= r[i][i]; }
    return out;
  };
}
export function fitNet(points, grid, controls = grid.map(n => Math.min(5, n + 1))) {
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
export function buildFormfind(base, inputs, controls) {
  const doc = structuredClone(base), net = solveFdm(inputs);
  doc.surface = { kind: 'formfind', ...structuredClone(inputs), control: fitNet(net.points, inputs.grid, controls) };
  const measured = formMeasurements(doc.surface);
  for (const field of ['fit_deviation_m', 'q_scale', 'max_equilibrium_residual_kn']) doc.surface[field] = measured[field];
  return doc;
}
