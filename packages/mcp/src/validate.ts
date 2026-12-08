import { kindForms, name, outName, specParts } from './tools/schema.ts';
type Schema = Record<string, any>;
export const isObject = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const bytes = (text: string) => Buffer.byteLength(text);
const short = (text: string, budget: number) => {
  let out = '';
  for (const char of text) { if (Buffer.byteLength(out + char) > budget) break; out += char; }
  return out;
};
/** Fit text into a byte budget at a word boundary, so a number is kept whole or dropped whole. */
const cut = (text: string, budget: number) => {
  if (bytes(text) <= budget) return text;
  const head = short(text, budget), space = head.lastIndexOf(' ');
  return (space > 0 ? head.slice(0, space) : head).replace(/[\s,;:(]+$/, '');
};
/** Keep a fix's first clause (the measured limit) and its last (the remedy): drop middle clauses before cutting words. */
const shorten = (fix: string, budget: number) => {
  const parts = fix.split('; ');
  while (parts.length > 2 && bytes(parts.join('; ')) > budget) parts.splice(parts.length - 2, 1);
  return cut(parts.join('; '), budget);
};
export const REFUSAL_BYTES = 300;
export function refuse(tool: string, arg: string, what: string, fix: string): never {
  const prefix = `${tool}.${cut(arg, 75)}: `, room = REFUSAL_BYTES - bytes(prefix) - 2;
  // The measured fault keeps priority: the remedy yields first, but never below 120 bytes.
  const shownWhat = cut(what, room - Math.min(bytes(fix), 120)), shownFix = shorten(fix, room - bytes(shownWhat));
  throw new Error(prefix + shownWhat + '; ' + shownFix);
}
function present(v: any, s: Schema): boolean {
  if (s.required && !s.required.every((k: string) => v?.[k] !== undefined)) return false;
  if (s.anyOf && !s.anyOf.some((x: Schema) => present(v, x))) return false;
  if (s.not && present(v, s.not)) return false;
  return true;
}
export function validate(tool: string, value: any, schema: Schema, arg = 'arguments', defs = schema.$defs ?? {}): void {
  if (schema.$ref) return validate(tool, value, defs[schema.$ref.split('/').at(-1)], arg, defs);
  // design_new publishes spec.frame and spec.panels as plain objects; the server checks them with the schemas frame_set and panels_set publish.
  if (tool === 'design_new' && schema.properties === undefined && Object.hasOwn(specParts, arg)) schema = specParts[arg];
  if (Array.isArray(schema.type)) {
    if (value === null && schema.type.includes('null')) return;
    const actual = Array.isArray(value) ? 'array' : typeof value;
    schema = { ...schema, type: schema.type.includes(actual) ? actual : schema.type.find((t: string) => t !== 'null') };
  }
  const primary = tool === 'design_new' ? 'surface' : tool === 'catalog_find' ? 'kind' : tool === 'design_export' ? 'format' : 'design';
  const fail = (what: string, fix: string): never => refuse(tool, arg === 'arguments' ? primary : arg, what, fix);
  if (schema.type === 'object') {
    if (!isObject(value)) fail('expected an object', 'use named fields in an object');
    // Brief site/entries have compact public schemas; the brief module validates their complete merged shape.
    if (!schema.properties) return;
    const known = Object.keys(schema.properties);
    for (const key of Object.keys(value)) if (!known.includes(key)) {
      refuse(tool, arg === 'arguments' ? primary : arg, `unknown argument ${arg === 'arguments' ? '' : arg + '.'}${key.slice(0, 50)}`, `use ${known.join(', ')}`);
    }
    for (const key of schema.required ?? []) if (value[key] === undefined) {
      refuse(tool, arg === 'arguments' ? key : `${arg}.${key}`, 'required argument', 'supply this field; see tools/list for allowed values');
    }
    for (const key of known) if (value[key] !== undefined) {
      validate(tool, value[key], schema.properties[key], arg === 'arguments' ? key : `${arg}.${key}`, defs);
    }
  }
  // The patch, extrude and cage branches publish no oneOf (decisions D4 and fs-contract-slim); their forms are checked here, where the published schema's block was walked.
  const oneOf = schema.oneOf ?? (tool === 'design_new' ? kindForms[schema.properties?.kind?.const] : undefined);
  if (oneOf) {
    const branches = oneOf as Schema[];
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
      fail('wrong number of entries', schema.maxItems === undefined ? `use at least ${schema.minItems ?? 0} entries` : `use ${schema.minItems ?? 0} to ${schema.maxItems} entries`);
    }
    value.forEach((v: unknown, i: number) => validate(tool, v, schema.items, `${arg}[${i}]`, defs));
  }
  if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number') fail('expected a number', 'use a numeric value such as 1, without quotes');
    if (!Number.isFinite(value) || (schema.type === 'integer' && !Number.isSafeInteger(value)) ||
      value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity) || value <= (schema.exclusiveMinimum ?? -Infinity)) {
      fail('number outside the allowed range', `use ${schema.type === 'integer' ? 'an integer' : 'a finite number'} ` +
        `from ${schema.exclusiveMinimum === undefined ? schema.minimum ?? '-1e6' : 'greater than ' + schema.exclusiveMinimum} to ${schema.maximum ?? '1e6'}`);
    }
  }
  if (schema.type === 'string' && typeof value !== 'string') fail('expected text', 'use a string; see catalog_find for names');
  if (schema.type === 'boolean' && typeof value !== 'boolean') fail('expected boolean', 'use true or false');
  const pattern = schema.pattern ?? (['design', 'name', 'spec.id'].includes(arg) ? name.pattern : arg === 'out' ? outName : undefined);
  if (pattern && !new RegExp(pattern).test(value)) fail('invalid name', `use a lowercase name such as ${arg === 'out' ? 'latest' : 'design-copy'}, at most 40 characters`);
  // Cage is never a brief form; the merger supplies its specific stated-side refusal using the stored brief too.
  const refusedCage = value === 'cage' && /^(?:spec\.)?brief\.form\[\d+\]$/.test(arg);
  if (schema.enum && !schema.enum.includes(value) && !refusedCage) fail('unknown value', `use ${schema.enum.join(', ')}`);
}

export function translate(tool: string, error: unknown, input: any = {}): never {
  const text = error instanceof Error ? error.message : '';
  if (text.startsWith(tool + '.') && Buffer.byteLength(text) <= REFUSAL_BYTES) throw error;
  const brief = /^(?:massing\.plan\.)?brief\.([^:]+): ([\s\S]*)$/.exec(text);
  if (brief) {
    const [what, ...fix] = brief[2]!.split('; ');
    refuse(tool, `${tool === 'design_new' ? 'spec.' : ''}brief.${brief[1]}`, what!, fix.join('; ') || 'revise the brief; see docs/BRIEF.md');
  }
  const match = /^(surface|framing|panels|curve|export|structure)(?:\.([A-Za-z0-9_.\[\]]+))?: ([\s\S]*)$/.exec(text);
  if (match) {
    const module = match[1]!, field = match[2] ?? '', detail = match[3]!;
    const [what = '', ...fix] = detail.split('; ');
    let arg = tool === 'design_new' ? (input.spec ? 'spec.surface' : 'surface') : 'design';
    if (tool === 'design_export' && module === 'export') arg = 'format';
    if (tool === 'design_new') {
      if (module === 'surface' || module === 'curve') {
        const path = field.replace(/^(?:normalise|point|curvature|summary|bounds)\.?/, '');
        if (/^(profile|arch|control|heights_m|length_m|sweep_deg|size_m|plan|grid|supports|q_ratio|edge_q_ratio|rise_m|load_kpa|box_m|torus_m|divisions|remove|extrude|crease)([.\[]|$)/.test(path)) arg += '.' + path;
      } else if (input.spec && ['framing', 'panels', 'structure'].includes(module)) {
        const group = module === 'panels' ? 'panels' : 'frame';
        arg = `spec.${group}`;
      }
    }
    const fields = tool === 'frame_set' ? ['rib_section', 'rib_spacing_m', 'purlin_section', 'purlin_spacing_m', 'supports'] :
      tool === 'panels_set' ? ['sheet', 'max_width_m', 'max_length_m', 'joint_m'] : [];
    if (fields.includes(field)) arg = field;
    if (module === 'structure' && tool === 'frame_set') arg = 'purlin_section';
    refuse(tool, arg, what, fix.join('; ') || (module === 'export' ? 'use another format or reduce the design size' :
      'review this value; use design_new to revise the surface or catalog_find for allowed names'));
  }
  refuse(tool, tool === 'design_new' ? 'surface' : tool === 'catalog_find' ? 'kind' : 'design',
    'unable to build or read this design', 'use design_describe to inspect the design and catalog_find for allowed names');
}
