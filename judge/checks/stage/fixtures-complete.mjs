// Every design check ships with at least one known-good and one seeded-fault fixture.
export default { id: 'fixtures-complete', run(input) {
  const s = input.selftest;
  return { score: 1 - new Set(s.findings.map(f => f.split(':')[0])).size / s.checks, evidence: { checks: s.checks, findings: s.findings.slice(0, 5) },
    fix: s.findings.length ? `add fixtures/design/<check>.cases.json cases for: ${s.findings.slice(0, 3).join('; ')} (orchestrator)` : '' };
} };
