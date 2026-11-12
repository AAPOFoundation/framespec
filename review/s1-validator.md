# Stage 1 validator report: fs-core and fs-curve

**Verdict: ACCEPT WITH FIXES, 7 / 10.**

The geometry and section arithmetic are correct to between 1e-9 and 1e-15 on every case I invented, no product code is fitted to the oracle inputs, the module boundaries hold and the output is byte-identical across runs. The score stops at 7 for three reasons: one real defect in `pointAt` that the scripts cannot see and that puts a wrong normal on the far springing of 46 % of three-centred arches, a summary that throws on two ordinary shapes after `normalise` has accepted them, and a judge whose stage arithmetic accepted all nineteen deliberately wrong product copies I scored with it.

Reviewed: product code at `2690d01` (unchanged for the stage 1 paths at `74d0183`, which landed during the review). All scratch scripts are in `.agent-work/validator-s1/`; each command below is `node .agent-work/validator-s1/<file>` from the repository root. Nothing in the product, `judge/` or `data/` was edited, the lock was verified and not rewritten, and nothing was recorded to the ratchet.

## Reproduction of the builder's figures

| Check | Result |
|---|---|
| `node judge/lock.mjs verify --seal <seal>` at `2690d01` | intact, 125 files |
| `check-run --suite stage --package fs-core` at `2690d01` | 1.000, ACCEPT (matches the builder) |
| `check-run --suite stage --package fs-curve` at `2690d01` | 1.000, ACCEPT (matches the builder) |
| Same at `74d0183` (lock intact, 134 files, new seal) | fs-core **0.994** (tests 0.967), fs-curve 1.000; see finding 5 |
| `git show --stat 5dafaae 6352475` | both commits stay inside their brief's paths |

## Findings, by severity

### 1. High, product: `pointAt(profile, 1)` returns the tangent of the start of the last arc

- Evidence: `packages/core/src/modules/curve/profile.ts:66-70`. The loop subtracts every segment length it passes; when rounding leaves the residue a few ulp above the last segment's length, the loop runs off the end, the residue becomes about 1e-16 and `t` becomes 0. Lines 81-82 overwrite the position with `seg.b` when `s === 1`, which hides the fault in the point and leaves it in the tangent.
- Numbers (`t2c-endtangent.mjs`): of 20,000 random three-centred arches, 9,253 (46.3 %) return a wrong end tangent; the worst is 86.87 degrees off (span 18.19, rise 1.97, haunch 1.77). `threeCentred(7.5, 2.5, 1.1)` returns `(0.5636, -0.8261)` where `(0, -1)` is correct. The extrude normal at `u = 1` for the worst case is `[0.055, 0, 0.9985]` where `[1, 0, 0]` is correct. On two-arc revolves the Gaussian curvature at `u = 1` is wrong in 1,519 of 4,998 cases (30.4 %).
- Why no script saw it: the oracle arch 8 / 3 / 1.5 and both reference jobs happen to round the other way, and the builder's test of `pointAt(1)` compares the point only.
- Fix: stop the walk on the last segment (`if (i === segments.length - 1 || distance_m <= seg.length_m) break;`) in `profile.ts`, and apply the same guard to the copy of the loop at `surface/geometry.ts:41-45`. Add a test that the end tangent of `threeCentred(7.5, 2.5, 1.1)` is `(0, -1)` within 1e-9.

### 2. High, judge: the stage total accepts wrong products

- Evidence (`t5-mutants.mjs`, results in `mutants-result.json`): nineteen wrong copies of product functions, built only in scratch, were scored with the judge's own `loadProbes`, `oracleAgreement` and `aggregate`, with `lint` and `selftest-kill` taken as 1 because neither reads product behaviour. All nineteen come out ACCEPT. Fourteen keep oracle agreement at 1.000 and lose one to five builder tests (totals 0.970 to 0.996; the fs-core copies include the one failure of finding 5); two pass every oracle and every builder test (1.000); the remaining three are described next.
- The two causes are separate. First, the oracles are 21 fixed public points: a module that is only a lookup table of the oracle answers scores 1.000 on oracle agreement and is accepted at 0.832 with 1 of 13 builder tests passing. Second, `lint` (weight 3) and `selftest-kill` (weight 1) give 4 of 11 points whatever the product does, so a package with one oracle in six wrong (I-section area, total 0.851) or two curvature oracles in fifteen wrong (0.864) clears the 0.80 bar.
- Fix: see judge gaps 1 and 2. The judge's `closed[...]` formulas are correct away from the oracle points (finding under "The judge itself"), so they can score the product at seeded inputs that are not in the repository.

### 3. Medium, product: `summary` and `curvature` throw on shapes `normalise` accepts

- Cone with its apex on the axis (`{start:[4,0], segments:[{to:[0,3]}]}`): `normalise` accepts it, `summary` throws `surface.curvature: non-smooth axis point; use x > 0 or a smooth sphere pole` (`geometry.ts:47-48`). A conical roof that closes at the top is the plain reading of "conical garden pavilion"; the reference job uses a frustum from radius 3 to radius 1 and so never reaches this.
- Patch with a collapsed edge or repeated control points: an exact rational sphere octant (pole row collapsed), a triangular patch, two identical rows and sixteen identical points all pass `normalise`; `summary` then throws `surface.normal: singular surface point` (`math.ts:13-17`), with the path `surface.normal` although the caller asked for a summary. Area and interior curvature of the same patches are correct.
- Fix: in `summary`, skip a sample whose normal is singular and report the count; return class `single` and `gauss_per_m2: 0` at a cone apex; refuse in `normalise` only a net of zero area, with a message that names the control rows that coincide.

### 4. Medium, product: the surface normal follows the drawing direction of the profile

- Evidence (`t8-misc.mjs`): the oracle's sphere zone drawn rim to top has normal . outward radial = -1.000000; the same sphere drawn top to rim gives +1.000000. The barrel arch drawn left to right has crown normal `[0, 0, 1]`, drawn right to left `[0, 0, -1]`. The brief asks only for unit length, and flipping the extrude normal in a scratch copy (M07) passes every oracle and all 40 builder tests.
- Consequence: stage 2 offsets members and panels along this normal, so the same building framed inside or outside its skin depending on how the agent listed the profile points.
- Fix: state one convention in `surface/README.md` (for example: away from the axis on a revolve, upward component positive on an extrude and a patch, or always `du x dv` with the direction documented), enforce it in `normal`, and pin it with an oracle (gap 5).

### 5. Medium, repository: an fs-core test fails at the current head

- Evidence: at `74d0183`, `node --test packages/core/test/profiles.test.ts` gives 6 pass, 1 fail (`limit and profile files preserve fixture numbers and structure with replacement provenance`, line 53). Commit `c165b7f` (judge hardening) added `prelim.steel_good_kg_m2` and `steel_bad_kg_m2` to `data/limits.json` with a source wording the test does not expect. `check-run --package fs-core` now prints 0.994 and ACCEPT, so the drop raises no flag.
- Fix: the test should compare values and structure and require only that no `data/` source says "fixture value"; alternatively the orchestrator aligns the two wordings. Rerun every merged package's `check-run` at each later merge (gap 14).

### 6. Medium, data: the placeholder corner radius overstates the heavier hollow sections

- Every catalogue row was recomputed by polygon integration of the outline (`t3-sections.mjs`), a method that shares nothing with the product's closed form or the judge's raster. Largest relative difference over area, `ix`, `iy`, `zx` and mass on all nine rows: 6.7e-9, which is the polygon's own discretisation. Three further shapes outside the oracles (corner radius below the wall thickness, a wide RHS, an I-section by the parallel-axis theorem) agree to 7e-9 or better.
- Against the published table: I had no network, so the comparison is with figures recalled from Australian tube makers' design tables and is recorded as recall, with every flag left `verified: false`.

| Row | Product kg/m, mm2, Ix mm4 | Recalled table | Difference |
|---|---|---|---|
| `CHS114.3x4.5` | 12.185, 1552.3, 2.343e6 | 12.2, 1550, 2.34e6 | -0.1 %, +0.1 %, +0.1 % |
| `SHS50x50x3.0` | 4.245, 540.8, 1.947e5 | 4.25, 541, 1.95e5 | -0.1 %, 0.0 %, -0.2 % |
| `SHS100x100x5.0` | 14.410, 1835.6, 2.711e6 | 14.2, 1810, 2.66e6 | +1.5 %, +1.4 %, +1.9 % |
| `RHS100x50x4.0` | 8.594, 1094.8, 1.341e6 | 8.49, 1080, 1.31e6 | +1.2 %, +1.4 %, +2.4 % |

- The CHS rows and the 3 mm SHS agree to the table's rounding. The five rows with walls above 3 mm are 0.7 to 1.5 % heavy and 1.4 to 2.4 % stiff, and an outer radius of 2.5 t on those rows reproduces the recalled figures to three significant digits (14.241 kg/m, 1814.2 mm2, 2.657e6 mm4 for the 100 SHS). The brief instructed `r_out_mm = 2 t` as a placeholder and the source text on each row says so, so this is a planner parameter and no invention by the builder; the error is on the unsafe side for stiffness.
- Fix when a person checks the table: `r_out_mm` 2.5 t for t above 3 mm, 2 t at or below it, with the table named in `source`.
- Reading of every row in `data/**`: each datum has a `source` and a boolean `verified`; the only `verified: true` is `steel.density_kg_m3` with `checked_by` and `checked_on`, as briefed; every designation matches its dimensions (script column "designation matches" on all nine); no derived property is stored; every profile limit carries "placeholder parameter, not a published limit; owner to verify". Two wordings read as statements of fact with no source of their own: the title of `conventional-2026.json` ("as a general fabricator offers them today") and the alloy "AL5005" in the sheet names.

### 7. Low, product

- Patch area on a strongly weighted rational net (weights 0.6 to 2.0, 5 x 6) is 8.9e-6 high: product 53.989010, converged reference 53.988533 (`t1b-area-conv.mjs`, Gauss-Legendre converged to ten digits and confirmed by triangle sums). The same net without weights agrees to better than 1e-8. This is inside the 1e-4 oracle tolerance and amounts to 5 cm2 on 54 m2.
- `model.ts:13` types a patch as `Point3[][]`, which excludes the weighted points the surface module accepts; `PanelRules` (line 42) lacks the `max_width_m` and `max_length_m` of the tool contract. No script runs a type check.
- The `api` functions trust their input (`surface/module.ts:13-19`): a raw patch holding NaN returns `[1.5, 1.5, null]`, a raw 3 x 3 patch returns area `null`, an unknown `kind` with a profile is measured as a revolve, and a revolve without `sweep_deg` returns `null`. Stage 3 handlers must pass every surface through `normalise`.
- Catalogue errors do not teach: `catalog: no finite limit nope.nothing` lists no known path, `catalog: unsupported section family` lists no family, `catalog: invalid provenance` names no file or row. `setDataDir` is separate state in `catalog` and `profiles`, so setting one leaves the other on the default folder.
- Curvature class limits are absolute per metre, so any shape scaled by 1e6 reads `flat`; coordinates of 1e200 return an area of `null` with no refusal. A profile with a sharp kink reads `flat` and a self-intersecting profile is accepted.
- A flat patch reports `min_radius_m` of 3.1e15 from rounding where an extrude of lines reports `null`.
- Each test run leaves a folder in `.agent-work/trash/` (21 at the time of writing).
- `judge/oracles.json`, `gauss-torus-inner`: the derivation prose says -0.214735; the literal -0.214737 is the correct value.

## Product geometry outside the oracles: largest errors

`t1-patch.mjs`, `t2-curve.mjs`. The references are my own: a recursive Cox-de Boor evaluator, fourth-order finite differences, Gauss-Legendre quadrature and closed forms.

| Case (none is in `oracles.json`) | Quantity | Largest error |
|---|---|---|
| Rational 5 x 6 net of my own | four corners interpolate | 8.9e-16 m |
| Same | point against my evaluator, 412 parameters including knots | 3.6e-15 m |
| Same | Gaussian curvature, `k_max`, normal against my differences | 7.4e-9, 7.7e-9, 3.9e-11 |
| Same | area | 8.9e-6 relative (finding 7) |
| Exact rational sphere octant, R 7.3, off-centre | distance to centre; K = 1/R2 at 300 points; area pi R2 / 2 | 3.6e-15 m; 3.3e-15; 1.6e-9 |
| Paraboloid on a 7 x 5 multi-span net by blossoming | point; K; `k_max`; normal; area | 3.2e-15 m; 2.0e-14; 1.7e-14; 1.2e-15; 5.0e-11 |
| Net translated by 1e6 m; scaled by 1e3 and 1e-3 | K and area invariance | 9.5e-9; 8.4e-15 |
| Three-centred arches 11.4/3.7/2.2, 6.3/1.1/0.4, 20/9.9/9.5, 3.2/1.55/0.05 | crown radius against bisection; points on a circle; length against 200,000 chords; tangency at both joints | below 2e-15; below 1e-10 m; below 1e-9; below 1e-9 |
| Extrude of those arches, length 17.3 | area; normal; `k_max` | below 1e-9; below 1e-6; below 1e-4 (reference limit) |
| Sphere cap drawn from the pole, bulge left, R 6 | area 2 pi R h; K = 1/36 including the pole; normal | below 1e-12; below 1e-9; below 1e-9 |
| Torus piece r 1.7, R 6.2, 25 to 160 degrees, sweep 135 | area; K at seven points across the sign change | below 1e-12; below 1e-9 |
| Concave neck (negative K) and a line + arc + line profile at 250 degrees | K, `k_max`, area, bounds | below 1e-6 (reference limit); bounds within 1e-3 m of a dense sample |

## Overfitting

No literal from `oracles.json` appears in `packages/core/src` (grep for 27 oracle values and their inputs returned nothing), there is no equality branch on a numeric constant, and every probe is a thin call into the general code path. The patch evaluator is a Cox-de Boor basis with analytic first and second derivatives and a quotient rule for weights; the sphere, paraboloid and invented-net results above could not come from a lookup.

## The judge itself

- Five seeded faults read against real practice: `member-claims/bad-chord-for-arc` (a rib scheduled at its 6 m chord for an 8.30 m arc) is the classic schedule error; `panel-fits-sheet/bad-small-sheet` (1.18 x 2.99 m patterns on a 0.6 x 1.2 m sheet) and `panel-surface-deviation/bad-flat-facets` (flat sheets standing 57 mm off a 3.075 m radius; I confirm 3.075 - sqrt(3.075^2 - 0.589^2) = 0.0570 m) are faults a real document contains; `member-roll-radius/bad-tight` (100 SHS at 0.25 m) is real in kind and extreme in size, with the 0.75 m graded case covering the realistic range; `load-path/bad-floating` (a purlin lifted 5 m) is real in kind, and no case sits just outside the support tolerance, which is where a real coordinate slip lands.
- Three oracles by hand: `three-centred-8-3`: R = (16 + 9 - 12) / 3 = 4.3333, beta = atan(2.5 / 1.3333) = 1.08084, length = 3 x 0.48996 + 8.6667 x 1.08084 = 10.8371, as the literal. `gauss-torus-inner` (double-curved): cos 135 / (4 + cos 135) = -0.707107 / 3.292893 = -0.214737, as the literal. `shs-rounded`: area 1900 - 0.858407 x 75 = 1835.62; Ix = (8,333,333.3 - 4 x 49,039.4) - (5,467,500 - 4 x 10,336.3) = 2,711,020.9, as the literal.
- The judge's own measuring code is right away from the oracle points (`t6-judge-geom.mjs`): `patchPoint` agrees with my evaluator to 2.8e-11 m on the rational net; `areaOf` on the torus piece and the bulge-left cap agrees to 1e-16; the closed-form curvature gives 1/36 on the cap and -0.077442 on the neck; `patchArea` at its default 48 lattice is 1.9e-5 off, which is ample for the coverage ramp.
- `judge/lint.mjs` on a planted module in scratch that imports another module's folder and the registry through `new URL(...)`, calls `Date()`, `process.hrtime`, `crypto.randomUUID`, `os.hostname`, loads `child_process` through `createRequire` and writes to stderr: score 1, no finding (`t8-misc.mjs`).

## Module boundaries and determinism

Imports under `packages/core/src` are Node built-ins, files of the same module, and type-only imports of `model.ts`; no module imports another module's folder or `registry.ts`. No clock, random, environment, network, process or print call exists in the stage 1 code. The same set of calls gives identical JSON twice in one process and the same SHA-256 (`894160f5bcd04004`) across four processes, including a different time zone, locale and working directory (`t7-determinism.mjs`).

## Refusals

Zero, negative, NaN and string radii; a chord above the diameter; rise above half the span; haunch at or above the rise; sweep 0 and 400; a revolve crossing the axis between its end points; 2 x 2, 3 x 4, 4 x 3 and ragged nets; NaN and zero or negative weights; ambiguous shorthand: all refuse with `surface.<path>: what; fix` in 42 to 111 bytes, and the fix names an allowed value (`t4-edges.mjs`). The exceptions are in findings 3 and 7.

## Judge gaps

Wrong product behaviour that the scripts accept, with the fixture or oracle that closes each. "M" numbers refer to `t5-mutants.mjs`.

| # | Gap | Evidence | Closed by |
|---|---|---|---|
| 1 | Fixed public oracle points; a lookup table passes | M10: oracles 1.000 | Score each probe against `closed[probe]` at seeded inputs held outside the builder's worktree, beside the literals |
| 2 | 4 of 11 points are independent of the product; 0.80 admits a fifth of the oracles wrong or 12 of 13 tests failing | M10 0.832, M11 0.864, M26 0.851 | Make `tests` critical for S1 packages, or raise the S1 bar to 0.95, or weight `lint` and `selftest-kill` at 1 in package totals |
| 3 | No oracle on `pointAt`, tangents or end points | Finding 1 | Probe `profile.point` with oracles at s = 0, 1 and both joints of `threeCentred(7.5, 2.5, 1.1)`, tangent included |
| 4 | Revolve curvature tested only with `bulge: right` | M05: 1.000 and 40 / 40 tests | Oracles: cap from `[0,6]` to `[4.8,3.6]`, radius 6, bulge left, K = 1/36; neck `[3,0]` to `[3,4]`, radius 5, bulge left, K = -0.077442 at u 0.5 |
| 5 | Normal direction unspecified and unprobed | M07: 1.000 and 40 / 40 tests; finding 4 | Probe `surface.normal` with oracles on the barrel crown and the sphere zone in both drawing directions |
| 6 | No oracle has weights | M02: oracles 1.000 | Rational sphere octant (control net in `t1-patch.mjs`): K = 1/R2, area pi R2 / 2 |
| 7 | No oracle has a net wider than 4 | M03: oracles 1.000 | Paraboloid on a 7 x 5 net by blossoming (`t1-patch.mjs`), K and area in closed form |
| 8 | Patch curvature probed only at the centre of a symmetric saddle, where two of three second-form terms vanish | M01, M12: oracles 1.000 | Add `at: [0.2, 0.7]` on the hypar (K = -(1/c2) / (1 + (x2 + y2)/c2)2) and one point of positive K on the paraboloid |
| 9 | Sweep below 360, extrude point scaling and arc-length parameter have no oracle | M04, M06 pass; M11 caught only through the torus | Area oracle at `sweep_deg: 135`; probe `surface.point` on an extrude at `v = 0.5` |
| 10 | `iy_mm4`, `zx_mm3` and the inner-radius clamp are outside the probe | M20, M21, M22: oracles 1.000 | Return and pin `iy_mm4` and `zx_mm3` in `section.properties`; add an RHS 200 x 60 x 8 with `r_out_mm: 5` |
| 11 | Catalogue behaviour (profile override in `limit`, the `verified` flag on rows, `specHash` ignoring the id) is checked by builder tests only | M23, M24, M25: oracles 1.000 | Judge-side rows: product `sections()` flags equal the `data/` flags; `limit` returns the profile value where both exist; two specs differing in id hash alike |
| 12 | Lint misses computed dynamic imports, `Date()`, `hrtime`, `randomUUID`, `node:os`, `createRequire`, stderr; a tree with no scanned file scores 1 | Planted tree scores 1 | Flag any `import(` whose argument is not a string literal and any `createRequire` in server code; extend the two patterns; score 0 when no file is scanned |
| 13 | No refusal or tolerance case for degenerate shapes | Finding 3 | `jobs.json` refusals or core fixtures: apex cone, collapsed-edge patch, sixteen identical points |
| 14 | A later merge can lower an accepted package without notice | Finding 5: fs-core 1.000 to 0.994 | Rerun every merged package at each merge and record S1 totals in the ratchet so the drop shows against `best` |
| 15 | No type check; the model types disagree with the modules | Finding 7 | A `tsc --noEmit` row in the stage suite |

## What I did not check

- No published table was opened: the catalogue comparison rests on recalled figures, and the 2.5 t corner radius is recalled from the standard and unverified.
- Stage 2 code (`modules/panels`, present in the tree during the review) and anything under `packages/mcp`.
- The 22 design checks beyond reading seven fixture files; the mutation run; the selftest's internals; the A/B harness and the taste rubric.
- Arcs above 180 degrees (the profile format excludes them), Windows paths, performance, and behaviour under a Node version other than 25.9.
- Whether stage 2 framing already reads `normal` or `pointAt` at `u = 1`; if it does, finding 1 is live in its output.
