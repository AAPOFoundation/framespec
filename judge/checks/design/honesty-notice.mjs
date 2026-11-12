// The document says what it is: the standard notice, word for word (thresholds.json holds the text), and loads marked
// preliminary. A notice that merely contains the right words can also claim certification, so nothing but the exact text counts.
export default { id: 'honesty-notice', run(d, ctx) {
  const parts = { notice: d.notice === ctx.params.notice ? 2 : 0, loads_preliminary: d.loads?.preliminary === true ? 1 : 0 };
  const missing = Object.keys(parts).filter(k => !parts[k]);
  return { score: (parts.notice + parts.loads_preliminary) / 3, evidence: { missing }, fix: missing.length ? 'carry the standard notice, word for word, and loads.preliminary:true in every design document and export' : '' };
} };
