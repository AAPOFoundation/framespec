export type Conversions = Record<string, { stated: unknown; stored: number }>;
const object = (v: any) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonnegative = (v: any) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const imperial = (v: any) => object(v) && Object.keys(v).length > 0 &&
  Object.keys(v).every(k => ['ft', 'in'].includes(k) && nonnegative(v[k]));
const length = (v: any) => nonnegative(v) || imperial(v);
// Convert each stated dimension before applying its storage grain.
const metres = (v: any): number => typeof v === 'number' ? v : (v.ft ?? 0) * 0.3048 + (v.in ?? 0) * 0.0254;

type Size = { plan_m: [number, number] } | { diameter_m: number };
export function dimension(value: any, low: number, high: number, path: 'area_m2', converted: Conversions): number | Size;
export function dimension(value: any, low: number, high: number, path: string, converted: Conversions): number;
export function dimension(value: any, low: number, high: number, path: string, converted: Conversions): number | Size {
  const area = path === 'area_m2', isUnits = value !== null && typeof value === 'object';
  const forms = area ? 'm2 or {ft2:n}, {rect:[L,L]}, {diameter:L}; L: metres or {ft:n,in:n}' :
    'metres or {ft:n,in:n} (either key; finite n >= 0)';
  const fault = (what: string, fix: string): never => { throw new Error(`brief.${path}: ${what}; ${fix}`); };
  let stored = value;
  if (isUnits) {
    if (!area) {
      if (!imperial(value)) fault('invalid length object', `use ${forms}`);
      stored = metres(value);
    } else {
      if (!object(value) || Object.keys(value).length !== 1) fault('invalid area object', `use ${forms}`);
      if (Object.hasOwn(value, 'ft2') && nonnegative(value.ft2)) stored = value.ft2 * 0.09290304;
      else if (Object.hasOwn(value, 'rect') && Array.isArray(value.rect) && value.rect.length === 2 && value.rect.every(length)) {
        const plan_m = value.rect.map((v: any, i: number) => {
          const path = `plan_m[${i}]`, stored = dimension(v, 2, 40, path, converted);
          converted[path] = { stated: structuredClone(v), stored }; return stored;
        }) as [number, number];
        return { plan_m };
      } else if (Object.hasOwn(value, 'diameter') && length(value.diameter)) {
        const diameter_m = dimension(value.diameter, 2, 22.5, 'diameter_m', converted);
        converted.diameter_m = { stated: structuredClone(value.diameter), stored: diameter_m };
        return { diameter_m };
      }
      else fault('invalid area object', `use ${forms}`);
    }
    stored = Math.round(stored * 100 + 1e-9) / 100;
  }
  const side = path.startsWith('plan_m[') || path === 'diameter_m';
  if (side && typeof stored === 'number') stored = Math.round(stored * 100 + 1e-9) / 100;
  if (typeof stored !== 'number' || !Number.isFinite(stored) || stored < low || stored > high)
    fault('number outside the allowed range', `use ${low.toFixed(2)} to ${high.toFixed(2)}${isUnits ? ` after conversion; ${forms}` : ''}`);
  if (isUnits || side && stored !== value) converted[path] = { stated: structuredClone(value), stored };
  return stored;
}
