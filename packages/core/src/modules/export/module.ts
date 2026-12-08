import type { DesignDoc } from '../../model.ts';
import { JOINT_STIFFNESS_REQUIREMENT } from '../../model.ts';
import { DEFLECTION_MARGIN } from '../../deflection-margin.ts';
import type { File } from './format.ts';
import type { CurveApi } from './geometry.ts';
import { schedule, scheduleTotals } from './schedule.ts';
import { partsFile } from './parts.ts';
import { bendNc1 } from './bend-nc1.ts';
import { dxf } from './dxf.ts';
import { svg } from './svg.ts';
import { isf } from './step-isf.ts';
import { isfAnalysis, isfSummary } from './isf.ts';
import { robot } from './step-robot.ts';
import { robotAnalysis, robotSummary } from './robot-frame.ts';
import { preview } from './preview.ts';
import type { PreviewInfo } from './preview.ts';
import type { PreviewCurve } from './preview-geometry.ts';

let dependency: CurveApi | undefined;
function curve(): CurveApi {
  if (!dependency) throw new Error('export.init: curve dependency is missing; call init(get) first');
  return dependency;
}
export const formats: Record<'json' | 'schedule' | 'dxf' | 'svg' | 'isf' | 'robot', (doc: DesignDoc) => File[]> = {
  json: doc => [{ name: 'design.json', text: JSON.stringify({ ...doc, joint_stiffness_requirement: JOINT_STIFFNESS_REQUIREMENT, interim_deflection_margin: DEFLECTION_MARGIN }) }],
  schedule: doc => {
    const parts = partsFile(doc, curve() as PreviewCurve);
    return [...schedule(doc), parts, ...bendNc1(parts)];
  },
  dxf,
  svg: doc => svg(doc, curve()),
  isf,
  robot,
};
export const api = { formats, isfAnalysis, isfSummary, robotAnalysis, robotSummary,
  preview: (doc: DesignDoc, info: PreviewInfo) => preview(doc, curve() as PreviewCurve, info) };
export const probes = { 'export.schedule_totals': ({ doc }: { doc: DesignDoc }) => scheduleTotals(doc) };

export default { id: 'export', kind: 'export', version: 1, requires: ['curve'],
  init(get: (id: string) => { api?: unknown }) {
    const api = get('curve').api as CurveApi;
    if (typeof api?.pointAt !== 'function') throw new Error('export.init: curve.pointAt is required');
    dependency = api;
  }, api, probes };
