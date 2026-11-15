# Stage 11 validator report: Framespec at f53df93

**Score: 7.0 / 10. Verdict: fs-judge14 and fs-fix12 close every review s10 reproduction I re-ran. The hidden seams are now found by the seam rows, the tight cold-bent cylinder is moved to robotic and refused when recorded cold-bent, the pavilion's false 3.2 degree kink is gone, the rational surface is bounded, the greedy adversary runs in 0.07 s at 800 panels, and each steep refusal now gives one message with figures and a remedy that builds. Three faults remain that the test suite does not catch, and all three let a cold-bent sheet strain past `strain.cold-bent` in designs the product builds. First, the judge and the product's classifier both read curvature only at a grid's interior nodes. A panel whose tightest bend lies on its border is accepted at the wrong radius: an accepted cylinder variant bends 14 panels to R 0.687 m (strain 0.0022) while the judge reads R 0.815 m, and on the pavilion 8 panels bend to R 0.305 m (0.0049) and are scored formable. Second, the new rule takes the larger of membrane and bending strain where the sheet's outer fibre carries their sum. Two accepted form-found designs hold 16 and 4 cold-bent panels at a combined 0.0029 and 0.0025. Third, panels_set breaks the 20 s budget. It took 28.6 s and 28.9 s at 129 panels, on the very remedy its own refusal named for a rational patch, and 22.2 s on a 366-panel pavilion. The between-sample bound holds for every stretch paired with a mould. Between two own grids, the closest-point border it is meant to bound can exceed it by up to 3.35 mm.**

All figures were measured in the pinned worktree `review-s11` at f53df93, Node 25.9, on a shared machine (load average about 4). Product runs used the review s10 stdio driver (`packages/mcp/src/server.ts`, one server per case, stopped after its case). Scores came from my scorer, which calls `scoreDesign` with the context check-run builds; I confirmed the headline cases with `node judge/check-run.mjs --suite design`. The measurements that decide each finding are my own code: principal curvatures by finite differences on the design surface, dense closest-point sampling of every paired stretch, and strain arithmetic.

Scratch is in `.agent-work/review-s11/v/`: `score.mjs`, `drive.mjs`, `summ.mjs`, `cases1.json` to `cases11.json`, `ws/` and `out/` (workspaces and replies), `dense-check.mjs` (bound against dense closest-point sampling), `zero-bound.mjs`, `bend-all.mjs`, `bend-detail.mjs`, `sum-check.mjs`, `report-check.mjs`, `greedy-adv2.mjs`, and the exported designs (`*-design.json`).

## Review s10 reproductions rechecked

| s10 # | Case | At f53df93 (my measurement) |
|---|---|---|
| 1 | `seam-between.json`, robotic | **Rows fixed.** divergence 0.4854 (7.16 mm sampled, 7.27 mm bound), kink-angle 0.3933 (19.15 degrees, 21.4 bound). Total 0.953 ACCEPT by check-run, as the owner's non-critical rows intend. |
| 1 | `a2-kink-only.json` | **Row fixed.** kink-angle 0.3933, 11.79 degrees (14.0 bound). Total 0.965 ACCEPT. |
| 1 | `a1-seam-8mm.json` | divergence 0.3933 (8.33 mm), kink-angle 0.3933 (22.2 degrees). Total 0.8975 ACCEPT. |
| 2 | `tightcyl-rob` over stdio | **Fixed.** 14 flat, 14 cold-bent, 14 robotic. My curvature on the 14 cold-bent gives R 1.55 m (0.0010); the 14 at R 0.633 m are robotic. Conventional puts them on 3 moulds. The s10 document now scores 0.776 below (panel-formable 0.5135). |
| 3 | `pav-rob-03` over stdio | **Fixed.** kink-angle 1 (0.147 degrees sampled, 1.906 bound); total 0.7133 (panel-bend-radius). |
| 4 | Report against score | **Fixed for the sampled figures.** The report equals the judge's `kink_deg` and `gap_mm` on all 13 designs I compared (finding 5 covers the bounds). |
| 5 | `steep-conv`, `steep-rob`, `-j0`, `-w08` | **Fixed.** One message with figures in 214 to 574 ms. The named remedy (frame spacing 0.75 m) builds 200 panels under both profiles and with each of the three panels_set argument sets, as the message states. |
| 6 | `rational-conv` | **Fixed.** surface-deviation is now bounded (0.04 mm sampled, 0.35 mm bounded). |
| 7 | Greedy, same corners | **Fixed.** 0.03 s at 400 and 0.07 s at 800 panels (4.8 and 18.2 s in s10). |
| 8 | Depot columns | Not re-measured. fs-fix12 states it and adds a test. |

## Findings, most serious first

### 1. Medium-high (judge and product agree). Bending strain is read only at a grid's interior nodes, so a panel bent tightest at its border passes

`gridCurvature` (judge) and the product's `gridCurvature` fit a quadric at nodes 1 to n-2 only. On a 5 x 5 grid that is the middle 3 x 3. Most own grids on these designs lie on the design surface (lattice off by about 1e-11 m), so the true curvature over the panel is the surface's own.

- **Accepted.** `tc-rob-p0.4` (`cases5.json`) is review s10's tight cylinder under robotic-forming with `purlin_spacing_m: 0.4`, which puts a panel border on the ridge. The product records 28 flat, 28 cold-bent and 7 robotic, and the design is accepted at 0.977: check-run gives `design:tc:robotic-forming: 0.977 >= bar 0.800 ACCEPT` with panel-formable 1. My curvature (`bend-detail.mjs`) on P31 and P33 gives R 0.812 m at the interior nodes but **R 0.687 m on the border nodes and over a 17 x 17 sampling of the panel**: bending strain 0.00218 against 0.002. The judge reads R 0.815 m, ratio 0.92. Fourteen cold-bent panels exceed the limit (`bend-all.mjs`).
- **Scored formable at 2.5 times the limit.** On `pav-rob-03`, P68, P215 and P282 sit at the patch corners. The judge's fit gives R 0.78 m (membrane 0.0009); my measure gives R 0.305 m on their border, 0.0049 bending and 0.0046 membrane. Eight panels are affected, and four more on `pav-rob-022`. panel-formable is 1 on both designs. They are below the bar only because of panel-bend-radius.

**Fix.** For an own grid on the design surface (the same 0.5 mm test `normalMode` uses), take the principal curvatures of S over the panel's region, bounded with the `derivBounds` hulls or sampled densely, as the kink row already does for normals. Otherwise, extend the fit to border nodes with one-sided neighbourhoods. Mirror the rule in `rationalise/measure.ts`. Add `tc-rob-p04-design.json` as a bad case for panel-formable.

### 2. Medium (judge and product agree). Cold-bent doubles are held to the larger of membrane and bending strain, but the outer fibre carries their sum

A sheet that is stretched in its plane and bent at the same time strains its outer face by membrane plus s kappa / 2. The fs-judge14 rule, max(|K| r^2 / 6, s kappa_max / 2), is right only when one term dominates. It under-reads by up to a factor of 2 when the two are equal, which is the case on the doubly curved panels the brief asks about. The judge's own two figures on product designs (`sum-check.mjs`) are below; every panel listed passes the max rule. check-run confirms ff2-rob: `design:edge-cables:robotic-forming: 0.968 >= bar 0.800 ACCEPT`, panel-formable 1.

| Design (total) | Cold-bent | Sum > 0.002 | Worst: membrane + bending = sum |
|---|---:|---:|---|
| ff2-rob (0.968 ACCEPT) | 24 | 16 | P39: 0.00198 + 0.00089 = 0.00287 |
| ff4-rob (0.9785 ACCEPT) | 18 | 4 | P6: 0.00194 + 0.00055 = 0.00249 |
| ff2-conv | 24 | 16 | P39: 0.00198 + 0.00089 = 0.00287 |
| dome-b (3 m dome, 0.35 m panels) | 84 | 16 | P49: 0.00174 + 0.00067 = 0.00241 |
| pav-rob-03 | 248 | 12 | P215: 0.00089 + 0.00192 = 0.00281 |

The classifier sits each membrane strain just under 0.002 (0.00198), so the sum lands about 1.4 times over. The limit is a placeholder (`verified: false`), and a membrane estimate of |K| r^2 / 6 is approximate. The rule is still inconsistent with the bending rule applied to cylinders, which is the case it was meant to align with. **Fix.** Hold a cold-bent double to membrane + s kappa_max / 2 in panel-formable and in the classifier. Alternatively, record in the contract why the larger alone is used.

### 3. Medium (product). panels_set exceeds the 20 s budget, including on a remedy the product itself named

- **The remedy the product named.** On a rational patch with interior weights 12 (`rat-w12-conv`, `cases8.json`), panels_set refuses in 148 ms with "frame_set rib_spacing_m and purlin_spacing_m to 0.75 (re-run: 129 panels)". Following that remedy (`rat-w12-conv-remedy`, `cases9.json` and `cases10.json`), panels_set took **28.6 s and 28.9 s wall** on two runs for 129 panels. design_score took 3.5 s on the result, so most of the time is in the product's panelling and rationalisation, not the judge. The budget estimate (2.5 s + 0.046 s per panel, about 8.4 s) does not foresee it. I did not profile it: a `--cpu-prof` run did not write its profile before the server was stopped.
- **The pavilion as panel counts grow.** Conventional panels_set took 16.3 s at 282 panels, **20.1 s** at 332 (`pav-conv-025`) and **22.2 s** at 366 (`pav-conv-022`). Robotic took 12.7, 15.2 and 16.9 s. The estimate counts only scoring, not mould fitting and the classifier.

**Fix.** Add the rationalisation's cost to the estimate, in mould-fit work and in closest-point work on a rational surface, and check a remedy's estimated time before naming it.

### 4. Low-medium (judge). The bound is a bound on the p-curve, and between two own grids the closest-point border departs from it

The fs-judge14 hand-off states that the bound is exact for the p-curves and equals the closest-point border only in the limit. I measured the difference. `dense-check.mjs` samples every paired stretch at 16 points between each pair of the judge's samples, projecting each point by the judge's own `sample()`. It compares the result with `seamOf` under the rows' options:

| Pairing | Stretches (ff2-conv, pav-conv-03, rational-conv; pav-rob-03) | Largest dense minus bound |
|---|---:|---|
| mould + mould | 165 | 0.000 mm, 0.000 degrees |
| mould + own grid | 152 | 0.000 mm, 0.000 degrees |
| own grid + own grid (both on S) | 597 + 703 | **3.35 mm** (pav-rob-03 P242\|P243, bound 0 mm), 0.155 degrees |

Seam-between and a2-kink-only also stay within their bounds under dense sampling (6.28 mm against 7.27 mm; 10.7 degrees against 14.0 degrees). The bound therefore holds wherever a mould is involved. Between two own grids that share their border nodes, the p-curve is the shared bilinear edge, and its bound is exactly 0. A design-surface point between nodes, however, projects onto two different chord facets (`zero-bound.mjs`: grid coordinate 3.9994 against 0 on P50\|P57 of rational-conv). Physically the shared edge is the right reading. The defect is the judge's inconsistency: its refined samples use the closest point, so on own-grid pairs `gap_mm` can carry up to about 3 mm of projection artefact whenever refinement fires, while its bound treats the border as the edge. No verdict changes on the designs I built. **Fix.** For own-grid panels, take refined samples on the p-curve the bound describes, at grid coordinates linear between the samples', rather than by closest point. Then sample and bound measure the same border.

### 5. Low (product). The `rationalised` report gives the sampled figures, not the bounds the rows score

The report now equals `kink_deg` and `gap_mm` exactly. Each row, however, scores `bound_deg` and `bound_mm`:

| Design | Report kink / gap | Row's bound |
|---|---|---|
| ff4-conv | 0.013 degrees / 1.97 mm | 2.694 degrees / 4.11 mm |
| free-rob | 0.011 degrees / 2.58 mm | 0.014 degrees / 5.20 mm |
| pav-rob-025 (332 panels) | 0.175 degrees / 0.89 mm | 2.352 degrees / 5.39 mm |
| pav-conv-025 | 0.063 degrees / 4.46 mm | 2.699 degrees / 4.77 mm |

No row is below 1 on these designs. If a bound ever exceeds its limit while the sample does not, which can happen when refinement stops at depth 6, the report will state 0.01 degrees beside a lowered score. **Fix.** Add `bound_deg` and `bound_mm` to the report.

### 6. Low (product). The steep-style refusal still names a u-only subdivision, and a joint figure where none applies

- **Joint figure where none applies.** With `joint_m: 0` the message reads "halving it along u 12 times leaves 5.0004 mm … its strip is 0.3 mm wide against the 0 mm joint". The joint plays no part there.
- **The v residual.** The rational case reads "cell u 1 of 7, v 4 of 7 (1.02 x 2.44 m): halving it along u 7 times leaves 5.2349 mm". The residual comes from the 2.44 m v extent, which the product never halves. The fs-fix12 hand-off identifies the u-only split and leaves it for a decision; I add only that the message cites it as though it were the user's constraint.

**Fix.** Omit the strip clause when the strip is not below the joint. Name the axis whose extent leaves the residual.

### 7. Low (judge, performance). The greedy signature can still be matched by panels with the same corners and centre

`greedy-adv2.mjs` uses an antisymmetric bulge that is zero on the centre row and grows 4 mm per panel. It takes 0.40 s at 100, 1.65 s at 200, **5.54 s at 400** and 20.66 s at 800 panels. Under the 380 cap that is about a quarter of the budget, acceptable today. **Fix**, if the cap rises: add the four edge midpoints' distances to their edge chords, each with the same 2 tol argument.

## Bounds on honest designs as panel counts grow

No honest design was refused by the seam bounds. On the pavilion at 282, 332 and 366 panels (robotic) and 282, 332 and 366 (conventional), divergence and kink-angle score 1. The largest bounds are 5.39 mm and 2.70 degrees, as the hand-off states (refinement stops at 0.9 times the limit). The rational patch with weights 0.15 scores 1, with a 2.691 degree bound. The margin is therefore about 10 % by construction. A design whose honest stretches need more than six halvings to fall below 5.4 mm will score its bound, and I did not find one.

## Judge gaps

- Curvature at border nodes (finding 1) and the membrane-plus-bending sum (finding 2).
- Own-grid refined samples by closest point against a p-curve bound (finding 4).
- Seam rows are not critical. A 19 degree hidden kink (`seam-between.json`) and a 22 degree one (`a1-seam-8mm.json`) are accepted at 0.953 and 0.8975. This is the owner's decision, recorded here only as the remaining risk.
- Revolve and extrude surfaces still have no E_S term (`bounded: false`). No product design rationalises moulds on them today.
- A crease in an own grid's first cell row, the s10 gap, is still not built as a fixture. With fs-judge14 an on-surface grid takes S's normal, so the crease can only hide in an off-surface grid.

## What I could not verify

- The full selftest, lint, product tests and stage suites, which write outside my permitted folders. check-run's fast selftest ran on each check-run.
- Where panels_set spends the 28.6 s on the rational remedy (no profile).
- Depot columns (s10 finding 8), not re-measured.
- A design at exactly 380 panels; I reached 366.
- Whether 0.002 cold-bent strain and 3 degrees match a fabricator's figures. Every limit is `verified: false`.
- Structural adequacy of any design.

## Side effects of this review

- I wrote only `review/s11-validator.md` and files under `.agent-work/review-s11/`. check-run wrote `judge/.scratch/selftest-fast.json` and `.agent-work/judge-preview-fixture/`; both were moved to `.agent-work/review-s11/trash/side-effects/`, and the then empty `judge/.scratch/` folder, which did not exist before, was removed. `node judge/lint.mjs` scores 1.000 with this report in place.
- Every stdio server I started was stopped after its case. I waited on no process with `pgrep`.
