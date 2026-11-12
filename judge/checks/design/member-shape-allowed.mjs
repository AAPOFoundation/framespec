// Every member has a shape the fabrication profile can make. conventional-2026 rolls straight members and constant-radius
// arcs; a free 3D path ("spline") needs a profile that lists it. The rule is profile data, not a property of the tool.
import { label } from '../../lib/api.mjs';
export default { id: 'member-shape-allowed', run(d, ctx) {
  const members = d.frame?.members ?? []; if (!members.length) return null;
  const out = members.filter(m => !ctx.rules.member_shapes.includes(m.shape === 'arc' || m.shape === 'spline' ? m.shape : 'straight'));
  return { score: 1 - out.length / members.length, evidence: { members: members.length, not_makeable: out.length, first: label(out[0]?.id ?? null, 80), shape: label(out[0]?.shape ?? null, 80), profile: ctx.profile.id },
    fix: out.length ? `${out.length} members are ${label(out[0].shape, 24)} paths, which ${ctx.profile.id} cannot bend; rationalise them to arcs or score against a profile that forms free paths` : '' };
} };
