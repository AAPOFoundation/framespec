export const arcLength = (radius_m: number, angle_deg: number): number => radius_m * angle_deg * Math.PI / 180;
export default { id: 'curve', kind: 'geometry', version: 1, api: { arcLength }, probes: { 'arc.length': (i: { radius_m: number; angle_deg: number }) => arcLength(i.radius_m, i.angle_deg) } };
