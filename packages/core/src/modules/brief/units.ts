export type Conversions = Record<string, { stated: unknown; stored: number }>;
const object = (v: any) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonnegative = (v: any) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const imperial = (v: any) => object(v) && Object.keys(v).length > 0 &&
  Object.keys(v).every(k => ['ft', 'in'].includes(k) && nonnegative(v[k]));
const length = (v: any) => nonnegative(v) || imperial(v);
// Keep exact converted side lengths until the final dimension (including area) is rounded.
const metres = (v: any): number => typeof v === 'number' ? v : (v.ft ?? 0) * 0.3048 + (v.in ?? 0) * 0.0254;

export function dimension(value: any, low: number, high: number, path: string, converted: Conversions): number {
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
      else if (Object.hasOwn(value, 'rect') && Array.isArray(value.rect) && value.rect.length === 2 && value.rect.every(length))
        stored = metres(value.rect[0]) * metres(value.rect[1]);
      else if (Object.hasOwn(value, 'diameter') && length(value.diameter)) stored = Math.PI * metres(value.diameter) ** 2 / 4;
      else fault('invalid area object', `use ${forms}`);
    }
    stored = Math.round(stored * 100 + 1e-9) / 100;
  }
  if (typeof stored !== 'number' || !Number.isFinite(stored) || stored < low || stored > high)
    fault('number outside the allowed range', `use ${low.toFixed(2)} to ${high.toFixed(2)}${isUnits ? ` after conversion; ${forms}` : ''}`);
  if (isUnits) converted[path] = { stated: structuredClone(value), stored };
  return stored;
}
