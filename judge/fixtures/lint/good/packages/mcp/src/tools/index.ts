export const instructions = 'One tool.';
const span_m = { type: 'number', minimum: 0.5 };
export const definitions = [{ name: 'design_new', description: 'Create a design; span in metres.',
  inputSchema: { type: 'object', additionalProperties: false, properties: { span_m, page: { type: 'integer' }, offset: { type: 'integer', minimum: 0 } } } }];
export const load = {};
