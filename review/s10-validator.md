# Stage 10 validator report: Framespec at c17f8ec

**Score: 6.5 / 10. Verdict: the six packages close what review s9 asked of them. Every s9 rationalisation document I re-ran now falls below the bar or, for the honest cold-bent dome, rises to accepted. The greedy cover takes 0.04 s at 400 identical panels where it took 5 s. Preview pages A01 and A25 now fail. Over stdio the product's records agree with the geometry it built: grids lie on the surface at their `uv` to 1e-8 mm, the uv rectangles tile the square with no overlap, the moulds fit by my own brute force to the figure the judge reports, the schedule's process and mould columns match the document, and on nine designs the product's mould count equals the judge's greedy G. Two faults remain that a test suite would not catch. First, the seam rows measure only at their stretch samples. A 7.2 mm seam with a 19 degree kink, hidden between those samples on two moulds that each pass surface-deviation, is accepted at 0.979, identical to the clean base. Second, a cold-bent double panel is judged by membrane strain alone. A near-cylindrical form whose panels the product records as cold-bent at R 0.63 m (bending strain 0.0024 against the 0.002 limit) is accepted at 0.981 by both product and judge. That is the same strain the contract refuses for a cylinder piece. A third issue sits on the honest side: the kink row reads own-grid normals from finite differences on narrow panels, and on the 282-panel pavilion it reports 3.2 degrees where the panels' true normals differ by about 0.3 degrees. The product's own `rationalised` report still measures only whole borders, so it states 0.05 degrees on that design while design_score limits the design at 3.2 degrees.**

Every number below was measured in the pinned worktree `review-s10` at c17f8ec, Node 25.9, on a shared machine. Product runs used my own JSON-RPC driver over stdio (`packages/mcp/src/server.ts`, one server per case, killed after its case). My scorer calls `scoreDesign` with the context check-run builds; headline cases were confirmed with `node judge/check-run.mjs --suite design` (no ABSOLUTE line in any run). Judge functions were imported to build seeded documents and to compare against. The measurements that decide each finding (dense seam sampling, brute-force closest points, principal curvatures, uv tiling, depot rows) are my own code.

Scratch, all in `.agent-work/review-s10/v/`:
- `score.mjs` (my scorer), `drive.mjs` (stdio driver), `cases1.json` to `cases3.json`, `ws/` and `out/` (workspaces and replies), `check-doc.mjs` (records against geometry), `kink-check.mjs`, `bend-check.mjs`.
- Judge attacks: `seam-between.mjs` with `seam-between.json`, `a1-seam-8mm.json` and `a2-kink-only.json`; `holes.mjs` with `b1-*.json` to `b3-*.json`; `inflate.mjs` with `c-inflate-*.json`; `bound-check.mjs`; `face-brute.mjs`; `greedy-adv.mjs`; `preview-rerun.mjs`.

## Review s9 reproductions rechecked

| s9 # | Case | At c17f8ec (my measurement) |
|---|---|---|
| 1b | r1, 9 mm seam with grids following poses (robotic) | **Fixed.** 0.704 below. Divergence 0.393 (8.91 mm, P15\|P16, paired on the surface); mould-reuse 0.378 (grid 4.5 mm off, limit 0.5 mm). check-run: 0.704 BELOW. |
| 1b | r1 control, pose moved alone | 0.7085 below (mould-reuse: P16 4.5 mm off its mould). |
| 1b | r1b, P15 4.9 mm out with its grid | **Fixed.** 0.723 below; mould-reuse 0.389 (grid 4.9 mm off); surface-deviation 0.974 (5.05 mm bounded). |
| 1a | r2, bump between samples | **Fixed.** 0.724 below; surface-deviation 0.389, 64.96 mm sampled, 94.88 mm bounded. The hand-off states 64.2 and 74.5 mm for the same document; the verdict is the same. |
| 1a | r2 control, dense mould unbumped | 0.979 accepted (0.15 mm bound). |
| 1c | r3, inflated count (conventional / robotic) | **Fixed.** mould-reuse 0 under both: 18 moulds, G 9, 10 allowed, grids 2 mm off. Totals 0.548 and 0.566. |
| 2 | r4, dome with cones marked cold-bent | **Fixed.** 0.9981 accepted (conventional), 0.9965 (robotic); panel-formable 1 (worst ratio 0.132, a cold-bent cone). |
| 4 | Greedy timing, s9's identical-panel set | **Fixed.** 100, 200 and 400 panels in 0.00 s each (5.1 s at 400 before). |
| 3 | Preview A01 (`data-type` script) | **Fixed.** Fails preview-score: "script names protected element meta, notice". |
| 3 | Preview A25 (`<link title=">"` data stylesheet) | **Fixed.** Fails preview-offline: "resource attribute". A26 to A29 fail the same way. |

The rest of s9's preview pages stand as the fs-judge11 hand-off says: 39 of the 50 dishonest pages still pass both rows, and 30 of the 49 honest pages still fail a row (H19, inline SVG `/>`, now passes). I tested that a script with two `type` attributes is read first-wins, as a browser reads it, so the A01 repair cannot be undone that way.

## Findings, most serious first

### 1. High (judge). Seams and kinks between the stretch samples are not measured: a 7.2 mm seam with a 19 degree kink is accepted unchanged

`seam-between.mjs` starts from `judge/fixtures/design/base/rationalise-own.json` under robotic-forming. P15 and P16 share the uv edge v = 0.5. Each mould is refined to a 60 x 60 clamped cubic B-spline with its control points at the Greville points, which reproduces the mould. One control point of each is then lifted 9 mm along the mould normal, P15 outward and P16 inward. Each lifted point's support box straddles the shared border, lies between border samples 1 and 2, and contains none of the panel's 25 grid samples (`seam-between.json`).

- My dense measure, the judge's own `seam` at 401 points along the shared edge, gives a **gap of 7.20 mm** (limit 6) and a **kink of 19.1 degrees** (limit 3). At the five points the judge uses it gives 0.00 mm and 0.000 degrees.
- The judge scores the design **0.979 ACCEPT, identical to the base**. Divergence is 1 (worst 0.04 mm elsewhere), kink-angle 1 and mould-reuse 1. Surface-deviation is 1 with 3.89 mm sampled and 4.51 mm bounded, so each mould is within the 5 mm tolerance. check-run gives `design:rationalise-own:robotic-forming: 0.979 >= bar 0.800 ACCEPT`.
- With a 100 x 100 net and a 3 mm lift (`a2-kink-only.json`), the hidden kink is 11.8 degrees at a bump of only 1.2 mm. That design is also accepted at 0.979.
- The between-sample bound is sound for what it bounds. My brute-force maxima (a 500 x 500 surface cloud, refined) are 4.58 and 4.66 mm on `a1-seam-8mm.json` (judge bounds 5.19 and 5.26 mm), 1.32 mm on `a2` (bound 1.82 mm) and 66.65 mm on s9's r2 (bound 94.89 mm, judge sampled 64.97 mm). Moulds that each stay within t = 5 mm can still open up to 2t = 10 mm against each other, which exceeds the 6 mm divergence limit, and kink has no bound at all. fs-judge11 bounded the deviation between samples but not the seam rows, so the s9 finding 1a construction carries over to them.

**Fix.** Sample each stretch at the moulds' own knot density: m at least two points per knot span of either mould over the pulled-back stretch, as `deviationBound` already sizes its lattice. Better, bound the stretch:
- gap(x) <= gap at the samples + h^2 (|A''| + |B''|) / 8 along the stretch, with the second-derivative hulls `secondBounds` already computes;
- kink between samples <= kink at the samples + h (kappa_A + kappa_B), with kappa from the same hulls.

Also refuse moulds above a control-net size. Add `seam-between.json` and `a2-kink-only.json` as bad cases for divergence and kink-angle.

### 2. High (judge and product agree on a wrong answer). Cold-bent double panels are not held to bending strain: an accepted design bends 3 mm sheet to R 0.63 m

The contract holds a cold-bent cylinder or cone to s / 2R <= `strain.cold-bent` (0.002, R >= 0.75 m at 3 mm). A `double` panel recorded `cold-bent` is judged only by membrane strain |K| r^2 / 6. A nearly developable but tightly curved panel therefore passes at any radius above the sheet's roll radius.

Reproduction: `tightcyl-rob` in `cases3.json`, over stdio. The surface is a 6 m patch whose cross-section is a ridge of about 0.6 m radius with a 30 mm sag along it (product summary: min_radius_m 0.675). It uses `frame_set` rib 1.0 and purlin 0.6, and `panels_set` with AL5005-3.0-1500x3000.
- The product records 28 double panels cold-bent and 14 flat, with unformable 0.
- `bend-check.mjs` measures the principal curvatures of the design surface over each cold-bent panel's uv (9 x 9, my finite differences). **14 of the 28 bend to R 0.633 m, a strain of 0.0024 against 0.002.**
- check-run: `design:tc:robotic-forming: 0.981 >= bar 0.800 ACCEPT`, with panel-formable 1, panel-bend-radius 1 and panel-surface-deviation 1.
- The same row would refuse those panels if they were recorded as cylinder pieces.
- On the 282-panel pavilion (`pav-rob-03`), 8 cold-bent doubles bend to R 0.305 m (0.0049, 2.4 times the limit). That design is below the bar on panel-bend-radius anyway, so nothing flagged them either.

Both hand-offs list this as not done ("Cold-bent double panels are still judged by membrane strain only"). It is reachable through the product with an ordinary call and ends in an accepted design.

**Fix.** In panel-formable, judge a cold-bent double by the larger of membrane strain and s kappa_max / 2. Take kappa_max from the grid's quadric fit, which `gridGauss` already builds; it gives both principal curvatures, not just K. Mirror the rule in the product's classifier, which should then choose moulded or robotic. Add `tightcyl-rob` as a bad case.

### 3. Medium (judge, honest side). The kink row reads finite-difference error on narrow own-grid panels as a kink

On `pav-rob-03` (pilot pavilion, robotic-forming, max_width_m 0.3, 282 panels), kink-angle is **0.83, at 3.213 degrees on P227\|P235**. Both panels are own-grid panels sampled exactly from the design surface, and B departs from the surface by 1.6 mm chord sag. `kink-check.mjs` compares each panel's judged normal with the design surface normal at the same points. P227 is within 0.06 degrees of it. P235's blended node normal is 3.25 degrees off at the worst point, which is the error of `gridNormal`'s one-sided second-order difference on a 0.082 x 0.160 uv panel at the curved edge. The design surface, which both panels follow within 1.6 mm, gives no such kink.

The judge's own model of the panel is also inconsistent. Its position is the bilinear cells, but its normal is a smooth blend of node normals. Read as cells, 274 of 703 stretches on the same design exceed 3 degrees. Read as blends, 1 does. Neither reading measures a fabricated panel. The design fails anyway on panel-bend-radius, so no verdict changes today, but the row will refuse honest fine panelisations as panel counts grow toward the cap.

**Fix.** For an own-grid panel whose grid is the surface at its uv lattice (grid off the surface by at most 0.5 mm, as moulded panels are already required to be), take the normal from the design surface at the projected parameter. Otherwise use the cell's own normal and judge the kink against the cell's chord angle. State in the contract what an own-grid panel's normal is.

### 4. Medium (product). The `rationalised` report measures only whole borders, so it disagrees with the score the same call returns

`plan.ts` (step 4) pairs only edges with the same interval and projects own-grid panels to the nearest node (`nodeProject`). Its comment says "as the judge pairs them", which has not been true since fs-judge12 and fs-judge13. It therefore ignores every T-junction stretch, and the product itself lays out T-junctions since fs-fix11. Reported figures against the judge's evidence on the same document:

| Case | Report kink / divergence | Judge kink / divergence |
|---|---|---|
| free robotic | 0 / 0 | 0.026 deg / 2.58 mm |
| ff4 conventional | 0.118 / 0.039 | 0.147 deg / 1.97 mm |
| ff2 conventional | 0.5 / 0.046 | 0.5 deg / 1.58 mm |
| pav-rob-03 | 0.053 / 0 | **3.213 deg (row 0.83)** / 1.61 mm |

On pav-rob-03, an agent reading `panels_set` is told the worst kink is 0.05 degrees while design_score lowers the design for a 3.2 degree kink. **Fix.** Use the judge's piecewise stretch pairing and the closest-point projection for own-grid panels, or report the judge's figures from the score the call already computes.

### 5. Medium (product). Refusals on a steep patch contradict each other and name no figure

The patch is 6 x 6 m with heights up to 9 m (`steep-*` in `cases2.json` and `cases3.json`). design_new accepts it (min radius 1.26 m, no singular samples) and frame_set builds 20 members. Then:
- With the default joint, panels_set says "joint consumes a panel; reduce joint_m or use larger bays".
- With `joint_m: 0`, it says "patch has no panel fit within tolerance; use a ruled surface or smaller panel bounds".
- With smaller bounds (0.8 m), it again says "joint consumes a panel … use larger bays".

Neither message names the cell, its size, the joint or a value that would work. The "reduce joint_m" message is given to a call that set no joint. **Fix.** Name the bay or cell and its developed width against 2 x joint, and the depth-12 split's residual error against the tolerance. Re-run the remedy before suggesting it, as review s9 asked for the crown.

### 6. Low to medium (judge). On a rational design surface the deviation row is not a bound, and the product does make such designs

The patch schema accepts a positive fourth weight, and the product rationalises the result. `rational-conv`: weights 4 in the middle, 64 panels, 17 moulds, conventional-2026. Surface-deviation then scores `sampled + E_M` with `bounded: false`, so it omits the surface term. The fs-judge11 hand-off says "No such rationalised design exists yet"; one does. The product's moulds are close (0.01 mm sampled, my 40 x 40 check 0.04 mm), so no verdict is wrong today. **Fix.** Bound a rational surface's second derivatives through the quotient rule over the weight range (weights positive, a hull for the numerator and denominator), or refuse rationalisation on a rational patch.

### 7. Low (judge, performance). The greedy cover is still quadratic for panels with equal corners but different shapes

`greedy-adv.mjs` builds panels with identical corner chords whose interior bulge differs by 4 mm each, so every pair passes `mayFit` and none fits. It takes 0.30 s at 100, 1.19 s at 200, 4.83 s at 400 and 18.2 s at 800 panels. Under the 380-panel cap that is about 4.5 s of the 20 s budget, which is acceptable today. **Fix**, if the cap rises: add an interior chord, such as the centre point's distance to the corner plane, to the signature. That keeps the 2 tol argument.

### 8. Low (product, schedule). The depot's `length_m` and `width_m` are the mould frame's x and y spans, not the longer and shorter sides

In ff2 conventional, M1 is listed as length 1.093 and width 1.675. Every depot row I checked matches the control-net box in the mould frame, as the header says, and the panel counts and marks match the document on all 11 to 17 rows of each design. **Fix:** sort the two spans or name the columns x and y.

## The rationalisation judge attacked: what held

- **Deviation bound.** It holds against my brute force on every mould I measured (above). The derivation's steps are correct: E_M has no mixed term because bilinear interpolation reproduces xy, q is bilinear so G has no first-order term, and the support intervals in `secondBounds` are right.
- **Own-grid projection (fs-judge13).** `faceClosest` matched a 300 x 300 brute force with local refinement on 1,200 random cells (warped, slivers, collapsed edges, bow-ties) to 2.2e-16 m, and its returned distance always matched its returned point.
- **Holes and overlaps.** Neither hides from the design suite:
  - A doubled P15 (`b1`) leaves no open edge and divergence 1, but panel-overlap scores 0.40 (3.07 % doubled).
  - A hole whose four neighbours are stripped of process, mould and pose (`b2`) is invisible to the rationalisation rows, but panel-overlap scores 0.40 and panel-coverage 0.90.
  - The plain hole (`b3`) scores 0.37 in both seam rows.
  - Holes smaller than panel-overlap's 0.2 % good share between unrationalised panels remain the pre-existing rows' business.
- **Count margin.** On the greedy base with honest grids, splitting clusters over extra copies of their moulds gives mould-reuse 1 at 10 moulds (G 9, one gratuitous mould by design), 0.5 at 11 and 0 at 18. The count cannot be inflated through the record any more, because the grids must lie within 0.5 mm of the surface.

## The product's rationalisation attacked: what held

| Case (stdio) | Panels | Moulds = judge G | panels_set / design_score (ms) | Total under its profile |
|---|---:|---|---|---|
| free robotic / conventional | 40 / 40 | 0 / 11 = 11 (12 allowed) | 1,778 / 350; 3,240 / 490 | 0.9776 / 0.569 |
| ff four edges robotic / conv | 46 / 46 | 0 / 11 = 11 | 2,867 / 1,020; 4,421 / 1,249 | 0.9785 / 0.5727 |
| ff two edges robotic / conv | 50 / 50 | 0 / 13 = 13 | 2,854 / 765; 4,887 / 1,197 | 0.9683 / 0.5699 |
| asymmetric conv | 40 | 36 = 36 (39 allowed) | 3,345 / 3,205 | 0.5393, 36 unformable named |
| asymmetric conv, 0.5 m panels | 331 | 0 (282 flat, 49 cold-bent) | 11,348 / 1,346 | 0.5438, unformable 0 |
| rational patch conv | 64 | 17 = 17 | 9,132 / 1,145 | 0.5681 |
| pavilion conv, 0.3 m | 282 | 17 = 17 (18 allowed) | **16,703** / 2,605 | 0.5445, 6 unformable |
| pavilion robotic, 0.3 m | 282 | 0 | 12,811 / 2,146 | 0.7105 |

- **Records against geometry** (`check-doc.mjs`, every case):
  - Every panel carries a process.
  - Every double carries a uv, and the uv rectangles sum to area 1 with zero pairwise overlap.
  - The grids equal the surface at the uv lattice to at most 3e-8 mm.
  - The poses are rigid.
  - My brute-force mould fit (mould 120 x 120 plus refinement) equals the judge's fit to 0.001 mm: 0 to 0.078 mm.
  - My 40 x 40 sampling of each cut lies within the judge's bound.
  - `panels.csv` process and mould columns match the document on every row.
  - `moulds.csv` lists one row per mould with the right panel count, marks and tolerance.
- **Counts.** The product's mould count equals the judge's greedy G on every design.
- **Refusals that teach.** On the asymmetric form, conventional-2026 names the panel, process and figure ("its mould forms 1 panel … the nearest other panel fits at 6.9 mm against 3 mm"). The remedy it names, smaller panels, works: at 0.5 m every panel is flat or cold-bent and nothing is unformable.
- **Call time.** Wall time stays within the 20 s budget. The pavilion's conventional panels_set at 282 panels took 16.7 s wall on this loaded machine, the closest to the budget. I did not build a design nearer the 380 cap.

## Judge gaps

- Seams and kinks between stretch samples (finding 1).
- Bending strain of cold-bent doubles (finding 2).
- Own-grid normals (finding 3).
- No E_S term on rational patches (finding 6), and none on revolve or extrude surfaces, where it is also flagged `bounded: false`. No product design rationalises moulds on those today.
- A grid normal's one-sided difference can hide a crease of the first row of cells on a fine own-grid panel. I derived this (lifting rows 1 and 2 by delta and 4 delta leaves the border normal unchanged) but did not build it.
- The preview reader's remaining static routes are as the fs-judge11 hand-off lists them. I agree with its proposal to compare the page with the product's template outside the data block.

## What I could not verify

- The full selftest, lint, product tests and stage suites. The product tests write outside my permitted folders.
- A design at or near the 380-panel cap: I measured 282 and 331 panels.
- Any preview page in a browser.
- Whether the 0.002 cold-bent strain and 3 degree kink placeholders match a fabricator's figures. Every limit is `verified: false`.
- Structural adequacy of any design.

## Side effects of this review

- I wrote only `review/s10-validator.md` and files under `.agent-work/review-s10/`.
- check-run wrote `judge/.scratch/selftest-fast.json` and `.agent-work/judge-preview-fixture/`. Both were moved to `.agent-work/review-s10/trash/side-effects/`.
- Every stdio server I started was killed after its case.
- One background wait loop I started used `pgrep -f`, matched itself and was stopped at once. None of my processes is running.
