// The judge's own kill rate: the share of seeded faults its checks score low. It guards every other number in the report.
export default { id: 'selftest-kill', run(input) {
  const s = input.selftest;
  return { score: s.kill_rate, evidence: { killed: s.killed, seeded: s.seeded, known_good: `${s.good_ok}/${s.good}`, quarantined: s.quarantined.slice(0, 6) },
    fix: s.kill_rate < 1 ? 'run node judge/selftest.mjs; each MISS names a check that no longer separates its fixtures (the orchestrator repairs the check or the fixture)' : '' };
} };
