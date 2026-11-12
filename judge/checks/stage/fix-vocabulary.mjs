// The judge's own advice against the product's tools: every tool, argument and document key named in a `fix` text of a design
// check exists in the product's tool table or in a design document (lib/vocabulary.mjs). A name the tools do not have sends an
// agent to a call that is refused, so the fault may lie in the judge's wording as much as in the table; the evidence names both.
import { loadTable } from '../../lib/table.mjs';
import { fixtureFixes, vocabularyOf, vocabularyScore } from '../../lib/vocabulary.mjs';
export default { id: 'fix-vocabulary', async run(input) {
  const t = await loadTable(input.root), { texts, docs } = await fixtureFixes(), r = vocabularyScore(texts, vocabularyOf(t.definitions, docs)), first = r.unknown[0];
  return { score: t.source === 'stub' ? 0 : r.score, evidence: { table: t.source, fix_texts: texts.length, names: r.named, unknown: [...new Set(r.unknown.map(u => `${u.check}: ${u.name}`))].slice(0, 6) },
    fix: t.source === 'stub' ? 'no product tool table yet at packages/mcp/src/tools/index.ts' : first ? `the advice of ${first.check} names ${first.name}, which no tool, argument or document key carries: add it to the tool table or report the judge's wording` : '' };
} };
