// Every frame member names a section that exists in the catalogue data. Under a profile with catalogue_only:false a member
// with its own `custom` dimensions earns half credit: it can be made, costs more, and needs an engineer's approval.
import { label } from '../../lib/api.mjs';
export default { id: 'section-in-catalog', run(d, ctx) {
  const members = d.frame?.members ?? [];
  if (!members.length) return { score: 0, evidence: { members: 0 }, fix: 'add frame members with frame_set' };
  const unknown = members.filter(m => !ctx.catalog.has(m.section)), custom = ctx.rules.catalogue_only ? [] : unknown.filter(m => ctx.section(m));
  return { score: 1 - (unknown.length - ctx.params.custom_credit * custom.length) / members.length, evidence: { members: members.length, unknown: unknown.length, custom: custom.length, first: label(unknown[0]?.section ?? null, 80) },
    fix: unknown.length ? `replace ${label(unknown[0].section)} with a catalogue section; list them with catalog_find kind:"sections"` : '' };
} };
