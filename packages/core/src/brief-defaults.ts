/** A stated ceiling may lower an unstated headroom default, never a stated requirement. */
export function headroom(b: { use?: string; headroom_m?: number; height_max_m?: number }): number {
  if (b.headroom_m !== undefined) return b.headroom_m;
  const standard_m = ['pavilion', 'shelter', 'kiosk'].includes(b.use ?? '') ? 2.1 : 2.4;
  return b.height_max_m === undefined ? standard_m :
    Math.max(1.8, Math.min(standard_m, Number((b.height_max_m - 0.3).toFixed(10))));
}
