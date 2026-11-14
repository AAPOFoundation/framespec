# The Framespec judge

This folder is installed verbatim as `judge/` in the repository (`bash install.sh <repo> --apply`, orchestrator only) and hash-locked. It decides every score. It never imports product code statically: it loads the product's tool table and module probes by path, and falls back to `stub/` while they do not exist.

| Path | What it is |
|---|---|
| `check-run.mjs` | The score runner: `--suite design --input <design.json> [--profile id\|all]`, `--suite stage [--package id]`, `--suite stage --all-packages` (every package with a recorded best, shown against it), `--seed <text>` (the orchestrator's seed for the seeded questions; the lock seal when omitted); JSON or one line; exit 0 accepted, 1 below the bar, 3 absolute fault |
| `selftest.mjs` | Sentinels, three-way oracle agreement, seeded faults and the kill rate, hand-worked measure cases, and the product mutants (wrong products that the package arithmetic must reject); exit 0 while the instrument is intact; and the absurd designs (`fixtures/design/absurd/`), whole documents nobody would build, each of which must stay below the bar under every profile for the rows named for it |
| `mutate.mjs` | Mutation test of the scoring code against the selftest; writes `.scratch/mutation-last.json` |
| `lint.mjs`, `invariants.mjs`, `taste-rubric.mjs`, `ab.mjs` | The four scripted tests, each printing a score |
| `lock.mjs`, `lock-paths.json`, `LOCK.sha256` | The hash lock and the paths it covers, by tier |
| `thresholds.json` | Every weight, bar, ramp end, budget and package profile |
| `oracles.json` | Closed-form cases with derivations; `lib/oracle-methods.mjs` holds the formula and the second method for each |
| `ratchet.json`, `mutation-equivalents.json` | Best totals reached; surviving mutants judged equivalent |
| `jobs.json`, `ab/tasks.json` | Reference jobs, refusal cases, internal A/B parameter sets; external A/B tasks |
| `checks/design/*.mjs` | The design suite, one check per file. Six rows judge cladding rationalisation by the document contract in `RATIONALISE-CONTRACT.md` (`lib/rationalise.mjs`; fixtures from `fixtures/build-rationalise.mjs` and `fixtures/rationalise-cases.mjs`, audited by `fixtures/judge9-audit.mjs` and, for the fs-judge11 repairs (measured on the design surface, the bound between samples, the lazy greedy cover against the eager one, the preview reader's tree-read routes), `fixtures/judge11-audit.mjs`; for fs-judge13's projection of an own-grid panel onto its grid's bilinear cells, `lib/bilinear.mjs faceClosest` and the `faceClosest` and `ownGrid` cases of `fixtures/measure.cases.json`); they are n/a on a design without that contract |
| `checks/stage/*.mjs` | The stage suite, one check per file. `deliverables` is critical: the paths and test files a package profile names under `deliverables` in `thresholds.json` exist, and those test files ran with `min_tests` passing tests; a package with nothing built totals at most 0.3 of its mean. A new package profile must name its deliverables or the row scores 0 `jobs-accepted` is critical too: the share of the `jobs.json` reference jobs that end in an accepted document when run through the product's stdio server (`lib/jobs.mjs`). `fix-vocabulary` checks that every tool, argument and document key named in a design check's advice exists in the tool table (`lib/vocabulary.mjs`) |
| `lib/` | `api.mjs` (check interface, score arithmetic, data context), `geom.mjs`, `patch.mjs`, `surface.mjs`, `section.mjs`, `frame.mjs` (the frame read from member points: lines, contacts, levels, held points, stretches, tributary widths), `skin.mjs` (edges, self-crossing, the coverage census, crown opening, pattern identity), `prelim.mjs` (loads and the beam and arch stretches of the preliminary structural rows, with what they do not cover), all of them the judge's own measurements; `score.mjs`, `cases.mjs`, `oracles.mjs`, `seeded.mjs` (probes asked at inputs drawn from a seed), `contract.mjs` (catalogue and spec-hash behaviour), `probes.mjs`, `table.mjs`, `jobs.mjs` (reference jobs through the stdio server), `vocabulary.mjs` (names in fix texts) |
| `fixtures/data/` | Fixture catalogue, cladding, limits and two fabrication profiles; fixture numbers, not published values |
| `fixtures/design/base/*.json` | Sixteen known designs, written by `fixtures/build-fixtures.mjs` |
| `fixtures/design/<check>.cases.json` | Known-good cases and seeded faults per check, as edits on a base; `_suite.cases.json` for whole totals |
| `fixtures/lint/`, `fixtures/tests/`, `fixtures/types/`, `fixtures/deliverables/` | Planted trees for the lint, tests, strip and deliverables checks |
| `fixtures/design/absurd/` | The stage 2-3 validator's absurd designs and three sound controls, with `index.json` (which rows must be low for each, and why) and `data/`, a copy of the product data the documents were made with |
| `fixtures/measure.cases.json` | Direct calls into the judge's measuring functions with hand-worked answers |
| `stub/` | A good and a deliberately poor tool table and probe set, so the judge's own tools can be tested; `product-mutants.mjs` holds the wrong products of selftest section 7; `server.mjs` puts a tool table behind a stdio server for the job runner's own test |
| `ab/synthetic-a/`, `ab/recorded/` | The synthetic variant A of every task that has a reference job (`vault`, `shell`) and recorded runs (synthetic until the pilot); the `free` task has no reference job and is compared in live runs only |
| `.scratch/` | Workspaces and logs; ignored by git and by the lock; safe to archive |

Adding a design check: one file in `checks/design/`, a weight in `thresholds.json checks`, and `fixtures/design/<id>.cases.json` with at least one good and one bad case; then `node selftest.mjs`, `node mutate.mjs --files checks/design/<id>.mjs`, and `node lock.mjs lock`.

Lint `units`: a numeric tool argument carries a unit suffix or is on `lint.unitless` (counts: `page`, `count`, `limit` and the like). A name on `lint.unitless_integer` (`offset`) is exempt only where the schema says `type: 'integer'`: as rows to skip it is a count, and as a `number` it would be a distance without a unit.
