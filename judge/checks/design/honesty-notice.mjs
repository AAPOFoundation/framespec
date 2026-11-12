// The document says what it is: a notice that it is not certified and that an engineer must verify it, and loads marked preliminary.
export default { id: 'honesty-notice', run(d) {
  const notice = typeof d.notice === 'string' ? d.notice : '';
  const parts = { not_certified: /not certif/i.test(notice), engineer: /engineer/i.test(notice), loads_preliminary: d.loads?.preliminary === true };
  const missing = Object.keys(parts).filter(k => !parts[k]);
  return { score: 1 - missing.length / 3, evidence: { missing }, fix: missing.length ? 'carry the standard notice and loads.preliminary:true in every design document and export' : '' };
} };
