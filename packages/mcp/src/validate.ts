type Schema = Record<string, any>;
export const isObject = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const short = (text: string, budget: number) => {
  let out = '';
  for (const char of text) { if (Buffer.byteLength(out + char) > budget) break; out += char; }
  return out;
};
export function refuse(tool: string, arg: string, what: string, fix: string): never {
  const prefix = `${tool}.${short(arg, 75)}: `;
  const ending = '; ' + short(fix, 170);
  throw new Error(prefix + short(what, 300 - Buffer.byteLength(prefix + ending)) + ending);
}
function present(v: any, s: Schema): boolean {
  if (s.required && !s.required.every((k: string) => v?.[k] !== undefined)) return false;
  if (s.anyOf && !s.anyOf.some((x: Schema) => present(v, x))) return false;
  if (s.not && present(v, s.not)) return false;
  return true;
}
export function validate(tool: string, value: any, schema: Schema, arg = 'arguments', defs = schema.$defs ?? {}): void {
  if (schema.$ref) return validate(tool, value, defs[schema.$ref.split('/').at(-1)], arg, defs);
  const fail = (what: string, fix: string): never => refuse(tool, arg, what, fix);
  if (schema.type === 'object') {
    if (!isObject(value)) fail('expected an object', 'use named fields in an object');
    const known = Object.keys(schema.properties);
    for (const key of Object.keys(value)) if (!known.includes(key)) {
      refuse(tool, arg === 'arguments' ? key : `${arg}.${key}`, 'unknown argument', `use ${known.join(', ')}`);
    }
    for (const key of schema.required ?? []) if (value[key] === undefined) {
      refuse(tool, arg === 'arguments' ? key : `${arg}.${key}`, 'required argument', 'supply this field; see tools/list for allowed values');
    }
    for (const key of known) if (value[key] !== undefined) {
      validate(tool, value[key], schema.properties[key], arg === 'arguments' ? key : `${arg}.${key}`, defs);
    }
  }
  if (schema.oneOf) {
    const branches = schema.oneOf as Schema[];
    const kinds = branches.map(s => s.properties?.kind?.const).filter(Boolean);
    if (kinds.length) {
      const chosen = branches.find(s => s.properties?.kind?.const === value?.kind);
      if (!chosen) refuse(tool, `${arg}.kind`, 'unknown surface kind', `use ${kinds.join(', ')}`);
      validate(tool, value, chosen!, arg, defs);
    } else if (branches.filter(s => present(value, s)).length !== 1) {
      fail('ambiguous or missing fields', `use exactly one of ${branches.map(s => s.required.join(' + ')).join(' or ')}`);
    }
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) fail('expected an array', `use at least ${schema.minItems ?? 0} entries`);
    if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity)) {
      fail('wrong number of entries', `use ${schema.minItems ?? 0} to ${schema.maxItems ?? 'more'} entries`);
    }
    value.forEach((v: unknown, i: number) => validate(tool, v, schema.items, `${arg}[${i}]`, defs));
  }
  if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value) || (schema.type === 'integer' && !Number.isSafeInteger(value)) ||
      value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity) || value <= (schema.exclusiveMinimum ?? -Infinity)) {
      fail('number outside the allowed range', `use ${schema.type === 'integer' ? 'an integer' : 'a finite number'} ` +
        `from ${schema.exclusiveMinimum === undefined ? schema.minimum ?? '-1e6' : 'greater than ' + schema.exclusiveMinimum} to ${schema.maximum ?? '1e6'}`);
    }
  }
  if (schema.type === 'string' && typeof value !== 'string') fail('expected text', 'use a string; see catalog_find for names');
  if (schema.type === 'boolean' && typeof value !== 'boolean') fail('expected boolean', 'use true or false');
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) fail('invalid name', 'use a simple lowercase name such as latest, at most 40 characters');
  if (schema.enum && !schema.enum.includes(value)) fail('unknown value', `use ${schema.enum.join(', ')}`);
}

export function translate(tool: string, error: unknown): never {
  const text = error instanceof Error ? error.message : '';
  if (text.startsWith(tool + '.') && Buffer.byteLength(text) <= 300) throw error;
  const match = /^(surface|framing|panels|curve)\.([A-Za-z0-9_.\[\]]+): ([\s\S]*?); ([\s\S]*)$/.exec(text);
  if (match) refuse(tool, (tool === 'design_new' && ['surface', 'curve'].includes(match[1]) ? 'surface.' : '') + match[2], match[3], match[4]);
  refuse(tool, 'arguments', 'unable to build or read this design', 'use design_new with a valid surface and catalog_find for allowed names');
}
