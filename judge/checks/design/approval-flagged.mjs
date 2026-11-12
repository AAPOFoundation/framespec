// Every non-standard member says so: a member with a free path, or a section outside the catalogue, carries
// approval: "engineer". The design may still score well under a profile that can make it; the flag keeps the limit visible.
import { label } from '../../lib/api.mjs';
export default { id: 'approval-flagged', run(d, ctx) {
  const special = (d.frame?.members ?? []).filter(m => m.shape === 'spline' || !ctx.catalog.has(m.section)); if (!special.length) return null;
  const bare = special.filter(m => m.approval !== 'engineer');
  return { score: 1 - bare.length / special.length, evidence: { non_standard: special.length, unflagged: bare.length, first: label(bare[0]?.id ?? null, 80) },
    fix: bare.length ? `${bare.length} non-standard members lack approval:"engineer"; flag every free-path or non-catalogue member` : '' };
} };
