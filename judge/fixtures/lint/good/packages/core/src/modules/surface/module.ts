let curve: { api: { arcLength(radius_m: number, angle_deg: number): number } };
export default { id: 'surface', kind: 'surface', version: 1, requires: ['curve'], init(get: (id: string) => typeof curve) { curve = get('curve'); },
  api: { stripArea: (radius_m: number, angle_deg: number, length_m: number) => curve.api.arcLength(radius_m, angle_deg) * length_m } };
