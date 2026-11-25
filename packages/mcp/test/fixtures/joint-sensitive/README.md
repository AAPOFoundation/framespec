# R42/R43 export corpus

`../joint-sensitive.json` records the 19 accepted document/profile entries from
measure-e's `accepted-nonfinite.json`, plus the retained R43 cap in both profiles.
Totals and acceptance are the pre-R42 product-data readings.

Base documents are read directly from the existing judge fixtures. These four
JSON files materialize the case operations named by each manifest entry's
`source`, using the existing judge case editor. They preserve the original
documents without adding the export assumption. No solver or detection logic is
included: every exported design receives the same R42 statement.

Evidence source: `~/Worktrees/framespec-scratch/evidence/measure-e/.agent-work/measure-e/`.
The optional evidence `fixture-docs/` directory was absent at dispatch; the
original case definitions supply these four documents instead.
