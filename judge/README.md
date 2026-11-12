# The Framespec judge

This folder is installed verbatim as `judge/` in the repository (`bash install.sh <repo> --apply`, orchestrator only) and hash-locked. It decides every score. It never imports product code statically: it loads the product's tool table and module probes by path, and falls back to `stub/` while they do not exist.

| Path | What it is |
|---|---|
| `check-run.mjs` | The score runner: `--suite design --input <design.json> [--profile id\|all]`, `--suite stage [--package id]`; JSON or one line; exit 0 accepted, 1 below the bar, 3 absolute fault |
| `selftest.mjs` | Sentinels, three-way oracle agreement, seeded faults and the kill rate; exit 0 while the instrument is intact |
| `mutate.mjs` | Mutation test of the scoring code against the selftest; writes `.scratch/mutation-last.json` |
| `lint.mjs`, `invariants.mjs`, `taste-rubric.mjs`, `ab.mjs` | The four scripted tests, each printing a score |
| `lock.mjs`, `lock-paths.json`, `LOCK.sha256` | The hash lock and the paths it covers, by tier |
| `thresholds.json` | Every weight, bar, ramp end, budget and package profile |
| `oracles.json` | Closed-form cases with derivations; `lib/oracle-methods.mjs` holds the formula and the second method for each |
| `ratchet.json`, `mutation-equivalents.json` | Best totals reached; surviving mutants judged equivalent |
| `jobs.json`, `ab/tasks.json` | Reference jobs, refusal cases, internal A/B parameter sets; external A/B tasks |
| `checks/design/*.mjs` | The design suite, one check per file |
| `checks/stage/*.mjs` | The stage suite, one check per file |
| `lib/` | `api.mjs` (check interface, score arithmetic, data context), `geom.mjs`, `patch.mjs`, `surface.mjs`, `section.mjs` (the judge's own measurements), `score.mjs`, `cases.mjs`, `oracles.mjs`, `probes.mjs`, `table.mjs` |
| `fixtures/data/` | Fixture catalogue, cladding, limits and two fabrication profiles; fixture numbers, not published values |
| `fixtures/design/base/*.json` | Five known designs, written by `fixtures/build-fixtures.mjs` |
| `fixtures/design/<check>.cases.json` | Known-good cases and seeded faults per check, as edits on a base; `_suite.cases.json` for whole totals |
| `fixtures/lint/`, `fixtures/tests/` | Planted trees for the lint and tests checks |
| `stub/` | A good and a deliberately poor tool table and probe set, so the judge's own tools can be tested |
| `ab/synthetic-a/`, `ab/recorded/` | The synthetic variant A and recorded runs (synthetic until the pilot) |
| `.scratch/` | Workspaces and logs; ignored by git and by the lock; safe to archive |

Adding a design check: one file in `checks/design/`, a weight in `thresholds.json checks`, and `fixtures/design/<id>.cases.json` with at least one good and one bad case; then `node selftest.mjs`, `node mutate.mjs --files checks/design/<id>.mjs`, and `node lock.mjs lock`.
