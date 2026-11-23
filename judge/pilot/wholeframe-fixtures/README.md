# Whole-frame expectations fixed before W4

These are preliminary gravity and fabrication expectations, not certification.
Run `judge/pilot/wholeframe.test.mjs` through the owner's testlock.sh and Node 25.9
wrapper with `--test --test-concurrency=2`. The test calls the real
`judge/lib/score.mjs::scoreDesign`; it does not substitute a solver or alter rows.

`expected.json` records byte hashes, original document paths, profile/data context,
independent oracle ratios, measured fabrication totals, and source-file hashes.
Documents are byte-for-byte copies. No runtime access to sibling worktrees is
needed. The SciPy ratios come from measure-e4's rerun of the measure-e2 independent
0.2 m oracle. The eight fabrication totals come from measure-e3's reachability
measurements (both beam-fed rows); measure-e4 confirms the hbox10 total and the
unchanged oracle verdicts. No expectation is generated from the implementation
under test. The original solver's recorded hash is provenance only: its source
was neither read nor ported.

The public score contract is `row.evidence.reading` (`beam` or `whole-frame` when
that reading passes) and `row.evidence.whole_frame_maximum_ratio` (a finite frame
maximum, or explicit `null` when there is no admissible whole-frame reading).
The eight accepted cases require whole-frame deflection and retain their already
passing beam bending row. Oracle agreement uses relative error <= 0.02; fabrication
totals use absolute error <= 0.005. These tolerances are literal in the tests.

Refusal controls retain their recorded data contexts. Both bad-hole contexts are
kept. Its near-unit numeric diagnostic and the bad-near-straight-arc diagnostic
are not admissible acceptance evidence. B23, B24, judge8-hourglass and the cap
must explicitly report no whole-frame reading in both beam-fed rows. The cap is
the retained review7-cap10-20-SHS100 interpretation; it is not a verified identity
for the historically unnamed cap. `free` is the old four-corner Free recipe.

The SHS50 replacement is retained as a separate refusal control: total 0.6002,
recorded bolted frame ratio 2.1460324014. That frame ratio is not labelled a SciPy
oracle. Native total preservation protects the class-B reply/remedy scenarios.

This contract is deliberately red at base 2a00252, before the whole-frame reading
exists. The authorized additions change the judge lock; only the owner may
review/reseal it. This task does not rewrite the lock.
