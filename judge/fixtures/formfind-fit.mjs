// Fixture builders retain their historical coarse fit sizes; scoring independently
// uses the finest identifiable net fit in lib/formfind-fit.mjs.
import { solveFdm } from '../lib/fdm.mjs';
import { formMeasurements } from '../lib/formfind.mjs';
import { fitNet as independentFit } from '../lib/formfind-fit.mjs';
export const fitNet = (points, grid, controls = grid.map(n => Math.max(4, Math.min(5, n + 1)))) => independentFit(points, grid, controls);
export function buildFormfind(base, inputs, controls) {
  const doc = structuredClone(base), net = solveFdm(inputs);
  doc.surface = { kind: 'formfind', ...structuredClone(inputs), control: fitNet(net.points, inputs.grid, controls) };
  const measured = formMeasurements(doc.surface);
  for (const field of ['fit_deviation_m', 'q_scale', 'max_equilibrium_residual_kn']) doc.surface[field] = measured[field];
  return doc;
}
