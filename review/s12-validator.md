# Stage 12 validator report: Framespec at 9033cb1

**Score: 7.5 / 10. Verdict: fs-judge15 and fs-fix13 close every review s11 reproduction I re-ran. The judge now reads strain over the whole panel and holds the outer fibre to membrane plus bending, so the s11 documents that hid border bends and summed strains are rejected, and the product's classifier mirrors the rule: on four rebuilt designs no cold-bent panel exceeds 0.002 by my own measurement, and the product's classes agree with the judge on six designs of my own. The report carries the bounds the rows score, the steep refusal names its splits correctly, and the old greedy adversary runs in 0.22 s at 800 panels. No new fault lets a bad panel pass. The faults I found all err the other way. The membrane formula |K|max r^2 / 6, with r half the longer corner diagonal, is not the strain a flat blank needs: on the product's own panels it reads 1.6 to 167 times what an achievable flat blank takes, worst on the long narrow strips the product makes. Under conventional-2026 that sends panels a workshop could cold-bend to moulds (36 of 46 on form-found recipe 2), calls 10 pavilion panels unformable that need 0.0017 against the 0.05 moulded limit, and the extra moulds feed the new call budget. That budget then refuses calls that would finish in 15.4 and 16.4 s, and its named remedy fails three times before a width that builds is reached.**

All figures were measured in the pinned worktree at 9033cb1, Node 25.9, on a shared machine (load average 3.6 to 4.6). Product runs used my stdio driver (`packages/mcp/src/server.ts`, one server per case, stopped after its case). Scores came from my scorer, which calls `scoreDesign` with the context check-run builds; I confirmed the headline cases with `node judge/check-run.mjs --suite design`. The decisive measurements are my own code: principal curvatures from the fundamental forms by finite differences on the design surface, a least-squares flat blank of each panel, and the strain arithmetic. Only `patchPoint` is shared with the judge.

Scratch is in `.agent-work/review-s12/v/`: `drive.mjs` (stdio driver; `HOOK=1` loads `hook.mjs`, which swaps `packages/core/src/budget.ts` for `nobudget.ts` with `checkWork` disabled, so a refused call's real time can be measured without changing the repository), `score.mjs`, `summ.mjs`, `strain-own.mjs`, `flatten.mjs`, `flat-selftest.mjs`, `flat-all.mjs`, `lattice-gap.mjs`, `ridge-synth.mjs`, `edge-spike.mjs`, `rep-vs-judge.mjs`, `greedy-adv2.mjs`, `greedy-adv3.mjs`, the case files (`cases*.json`, `timing.json`, `timing-nb.json`, `remedy-chain.json`, `own.json`, `ridge.json`), and `ws/` and `out/` (workspaces, exported designs and replies).

## Review s11 reproductions rechecked

| s11 # | Case | At 9033cb1 (my measurement) |
|---|---|---|
| 1 | `tc-rob-p0.4`, rebuilt over stdio | **Fixed.** 28 flat, 14 cold-bent, 21 robotic (s11: 28, 28, 7). My 33 x 33 read finds no cold-bent panel over 0.002; worst P25, 0.00013 + 0.00097 = 0.00110 at R 1.55 m. check-run: 0.977 ACCEPT with panel-formable 1. |
| 1 | The s11 `tc-rob-p04` document, rescored | **Rejected.** 0.6936, panel-formable 0.3206, 14 not formable; P40 reads R 0.687 m. |
| 1 | `pav-rob-03` corner panels | **Fixed.** Rebuilt: 64 robotic, 218 cold-bent, none over 0.002 (worst P247, 0.00192). The s11 document now scores 0.6891 with 30 panels not formable (P282 at R 0.323 m, 0.0093). Kink 0.038 degrees sampled, 0.34 bound. |
| 2 | `ff2-rob` | **Fixed.** Rebuilt: 46 robotic, 4 cold-bent, worst P3 0.00169; check-run 0.968 ACCEPT. The s11 document: check-run 0.657 BELOW, 20 not formable. |
| 2 | `ff4-rob` | **Fixed.** Rebuilt: 42 robotic, 4 cold-bent, worst P33 0.00198; 0.9785 ACCEPT. The s11 document: 0.7031, 14 not formable. |
| 3 | Rational remedy (weights 12, 129 panels) | **Fixed.** At 1.2 m bays panels_set refuses in 2.1 s and names no bay (`0.75 m: 129 panels, 36 s`); frame_set at 0.75 m refuses in 0.75 s. With the budget check disabled the same panels_set took 28.5 s, so both refusals are right. |
| 3 | Pavilion at 332 and 366 panels (conventional) | **Fixed.** Refused in 1.7 and 1.8 s (estimates 33 and 34 s). With the check disabled, 332 panels took 24.4 s. |
| 4 | Own-grid refined samples | Taken on the p-curve (`onPcurve`), as the hand-off states. The closest-point border can still lie 3.35 mm from it; I did not re-measure that. |
| 5 | Report against the rows | **Fixed.** `worst_kink_bound_deg` and `worst_divergence_bound_mm` equal the judge's `bound_deg` and `bound_mm` on all five designs compared (ff2-conv, ff4-conv, dome-b-conv, the 176-panel pavilion and the rational remedy). |
| 6 | Steep refusal text | **Fixed.** With `joint_m: 0`: `the 0.3 mm strip is where the 12 halvings allowed end`; conventional: `the 8.4 mm strip is under the 10 mm joint`; both say `halved ... along u, never along v` (the owner's u-only decision). |
| 7 | Greedy, same corners and centre | **Fixed for that adversary.** 0.06, 0.07, 0.14 and 0.22 s at 100 to 800 panels (s11: up to 20.66 s). Finding 5 gives one the spreads do not stop. |

## Findings, most serious first

### 1. Medium (judge and product agree; errs on the safe side). The membrane formula reads many times the strain a flat blank needs, worst on narrow strips, and now drives moulds, false refusals and the budget

Both the judge (`lib/rationalise.mjs panelStrain`) and the product (`rationalise/measure.ts strainOf`) take membrane strain as |K|max r^2 / 6, r half the longer corner diagonal. The Bertrand-Diguet-Puiseux term describes a geodesic disc of radius r. A strip of width w along a curve is different: in Fermi coordinates about its centre line, the fibre at distance y differs in length by K y^2 / 2 from its flat counterpart (to leading order, with the blank cut to the centre line's geodesic curvature), so the strain is of order |K| w^2 / 8 and does not depend on the strip's length. With r the half-diagonal, a 0.25 x 2.4 m strip is read as a 1.2 m disc.

I checked this with an independent measurement. `flatten.mjs` samples a panel's surface on a fine lattice, triangulates it, and finds a flat blank by least squares on edge strain; the largest principal strain of that blank, per triangle, is the membrane strain of one real flat-to-shape map, so the strain the sheet needs is at most that figure. `flat-selftest.mjs` checks the method on closed forms:

| Shape | Flat blank | Rule \|K\| r^2 / 6 | K w^2 / 8 | Rule / blank |
|---|---:|---:|---:|---:|
| Cylinder R 1 m, 0.6 x 0.6 m | 1e-15 | 0 | 0 | |
| Sphere R 8 m, strip 0.25 x 2.4 m | 7.8e-5 | 3.79e-3 | 1.22e-4 | 48 |
| Sphere R 3 m, strip 0.3 x 1.5 m | 8.1e-4 | 1.08e-2 | 1.25e-3 | 13 |
| Sphere R 3 m, square 0.6 m | 2.07e-3 | 3.33e-3 | 5.0e-3 | 1.6 |

On the product's own panels (`flat-all.mjs`):

| Design (profile) | Doubles | Rule / blank, median (range) | Moulded or robotic panels whose blank plus bending is within 0.002 |
|---|---:|---|---|
| ff2-conv, form-found recipe 2 (conventional, 23 moulds) | 50 | 8.3 (2.0 to 37) | 36 of 46 moulded |
| ff4-conv (conventional, 16 moulds) | 46 | 3.5 (1.8 to 10.3) | 30 of 42 moulded |
| free-conv (conventional, 12 moulds) | 40 | 2.7 (2.2 to 7.2) | 20 of 40 moulded |
| Pavilion at 0.5 m width (conventional, 176 panels, 23 moulds) | 176 | 13.7 (4.9 to 84) | 32 of 46 moulded |
| pav-rob-03 (robotic) | 282 | 21.1 (3.4 to 167) | 44 of 64 robotic |
| Hypar, saddle, dome-b (my designs) | 49, 48, 100 | 1.7, 1.7, 2.0 | 32 robotic on dome-b |

Example, ff2-conv P46 (0.26 x 1.54 m, moulded): the rule reads 0.01671 + 0.00124 = 0.01795, while the flat blank takes 0.00056, so its outer fibre is 0.00056 + 0.00124 = 0.00179.

Two consequences follow:

- **False refusals.** The 176-panel conventional pavilion, the only width that fits the budget (finding 2), reports 10 moulded panels unformable, for example `P22 strain 0.0941 against 0.05`. P15, P22 and P29 need 0.0013, 0.0017 and 0.0019 on a flat blank, stable from 9 to 41 lattice points across. Their |K|max sits in a band about 5 cm wide at the fitted patch's free edge (`edge-spike.mjs`: K up to 0.94 per m^2 within u < 0.04, falling to 0.13 by u = 0.07), which the pointwise maximum then spreads over a 0.72 m half-diagonal.
- **Mould inflation feeding the budget.** fs-fix13 reports that the new classifier took the 332-panel conventional pavilion from 26 moulds to 41. Moulds cost 0.375 s each in the estimate, 15.4 s of that pavilion's 33.2 s. If the share I measured at 176 panels holds there (32 of 46 moulded panels within 0.002 on a flat blank), most of those moulds serve panels a workshop could cold-bend.

The rule never read below the flat blank on any panel I measured (smallest ratio 1.6), so this finding is about conservatism and not about bad panels passing. A real sheet under compressive membrane stress can buckle, and `strain.cold-bent` is a placeholder (`verified: false`), so the owner should set the limit with a fabricator once the figure measures what it names.

**Fix.** Read membrane strain as |K|max min(d^2 / 6, w^2 / 8), with d the half-diagonal and w the panel's shorter side (the strip bound above; it stays at or above the flat blank on every panel here). Better still, have both the judge and the product compute a least-squares flat blank; the product needs one to cut the panel anyway. Add the pavilion's P22 and ff2-conv P46 as known-good cold-bendable or mouldable fixtures.

### 2. Medium-low (product). The call budget refuses calls that finish in 15 to 16 s, and its named remedy fails three times before one builds

I ran each refused call again with `checkWork` disabled (`HOOK=1`; the repository is unchanged) and timed panels_set over stdio:

| Conventional pavilion | Panels, moulds | Estimate | Measured | Estimate / measured |
|---|---|---:|---:|---:|
| max_width_m 0.45 | 196, 24 | 20.5 s, refused | 15.4 s | 1.33 |
| max_width_m 0.4 | 216, 27 | 22.6 s, refused | 16.4 s | 1.38 |
| max_width_m 0.3 | 282, 32 | 27.5 s, refused | 20.4 s | 1.35 |
| max_width_m 0.25 | 332, 41 | 33.2 s, refused | 24.4 s | 1.36 |
| Rational weights 12, 0.75 m bays | 129, 18 | 35.6 s, refused | 28.5 s | 1.25 |

The refusals at 196 and 216 panels cost calls that would have finished with 4.6 and 3.6 s to spare. Under conventional-2026 the pavilion now builds only from 0.5 m (176 panels, 13.9 s).

The remedy is computed with moulds proportional to panels, but they fall more slowly (40 moulds at 366 panels, 24 at 196). Following each message in turn from `max_width_m 0.22` (`remedy-chain.json`):

1. At 0.22 m: `about 201 panels (1.8x the panel area)`, so I set 0.396 m.
2. At 0.396 m: 226 panels, 30 moulds, refused, `about 182 panels (1.2x the panel area)`.
3. That points to about 0.47 m; at 0.44 m (194 panels) and 0.47 m (188 panels) both are refused with `estimated call time 20 s exceeds the 20 s budget ... (1.0x the panel area)`, and 0.5 m builds.

The last message rounds 20.5 s to 20 s and gives a factor of 1.0, so an agent cannot act on it. Each refusal is fast (1.0 to 1.8 s), so this costs turns and not time.

**Fix.** Fit the mould term without the 10 % raise, or hold the estimate to a fitted percentile rather than the slowest point, and tolerate the occasional overrun. Find the remedy the way panelise already finds a tolerance remedy: run panelise and rationalise (about 0.5 s) at candidate widths, and name a `max_width_m` whose estimate passes. Print the estimate to one decimal.

### 3. Low (product). The conventional rational patch is refused with no remedy, and frame_set names a lever that cannot help

For the weights-12 rational patch, panels_set at 1.2 m bays ends with `no smaller bay fits the 20 s budget (0.75 m: 129 panels, 36 s)`. frame_set at 0.75 m says `shrink the surface ... or use a patch with fewer control rows`. The patch is already a 4 x 4 net. Of the 1.51 s estimated per mould, 1.375 s is the weight-spread term (0.125 x (12 - 1)), so the lever is the weights, and under robotic-forming the same surface needs no moulds: the robotic run at 1.2 m bays names 0.75 m (129 panels), which fs-fix13 timed at 7.2 s. **Fix.** When the mould term dominates, name the weight spread and the robotic-forming profile in both refusals.

### 4. Low (judge and product agree). The 17 x 17 lattice ignores knot lines, where a bicubic patch's curvature peaks

On a clamped uniform bicubic B-spline, S_uu varies linearly within a knot span, so a curvature ridge from a raised control row peaks on a knot line. `ridge-synth.mjs` places that knot midway between two lattice lines. The lattice then under-reads kappa_max by 3.6 % on a panel one span long, 7.2 % at two spans and 13.2 % at three; with a raised row of 0.15 m, the bending strain reads 0.00172 against 0.00198. On the product's designs (`lattice-gap.mjs` on tc-rob-p0.4, ff2-rob, the pavilion and the rational remedy, dense 65 x 65 plus every knot line) the largest under-read is 0.04 %, and no cold-bent verdict changes. Built over stdio, my ridge surfaces placed panel edges symmetrically about the ridge, so the lattice hit it. Finding 1's over-read is far larger than this gap on any shape I built, so the gap matters only once finding 1 is fixed. **Fix.** Add the knot lines that cross the panel's uv rectangle to the lattice, in `panelCurvature` and in `surfaceCurvature`.

### 5. Low (judge, performance). Panels with equal principal spreads still force the greedy cover's pairwise fits

`greedy-adv3.mjs` gives every panel the same corners, centre node, edge lengths and principal spreads. Each z-offset vector is drawn at random, at the same norm, from the subspace that is zero at the corners and centre and orthogonal to 1, x and y, so the centred covariance, and with it the singular values, is identical while the shapes differ beyond the 3 mm fit. Times: 0.34, 1.16, **4.56** and 18.08 s at 100, 200, 400 and 800 panels (800 moulds each), the same as s11's adversary before the spreads were added. Under the 380 cap that is about a quarter of the budget, and no honest design has this structure. **Fix**, if the cap rises: add the sorted distances of the 25 nodes from their centroid. Each moves by at most 2 tol under a rigid placement within tol, and the multiset differs between these panels.

## Judge gaps

- Membrane strain by the half-diagonal, not the panel's width (finding 1), and the pointwise |K| maximum over the panel, which fs-judge15 flags itself.
- Knot lines missing from the curvature lattice (finding 4).
- Between two own grids the judge measures the p-curve, and the closest-point border can lie up to 3.35 mm and 0.155 degrees from it (fs-judge15 hand-off; not re-measured).
- Seam rows are not critical (owner decision); a 19 degree hidden kink was accepted in s11.
- An own grid off the design surface is read by a one-sided quadric fit at its border nodes, which does not extrapolate past the last node.
- Revolve and extrude surfaces have no E_S term (s11); not re-checked.

## What I could not verify

- The full selftest, lint run, product tests and stage suites, which write outside my permitted folders. check-run's fast selftest ran on each check-run.
- That the flat blank is the least strain a sheet can take. It is the strain of one achievable map from a least-squares relaxation, so the true minimum is at or below it; the conclusions depend only on that direction.
- Whether elastic cold bending of a doubly curved 3 mm sheet at these membrane strains avoids buckling, and whether 0.002 and 0.05 match a fabricator's figures. Every limit is `verified: false`.
- The robotic-forming rational patch at 0.75 m bays (finding 3) was not timed here.
- Budget timings on an idle machine; at load 6 to 8 fs-fix13 measured ratios of 1.1 to 1.3, at load about 4 I measured 1.25 to 1.38.
- A design at exactly 380 panels, depot columns (s10 finding 8), and the structural adequacy of any design.

## Side effects of this review

- I wrote only `review/s12-validator.md` and files under `.agent-work/review-s12/`. check-run wrote `judge/.scratch/selftest-fast.json` and `.agent-work/judge-preview-fixture/`; both were moved to `.agent-work/review-s12/trash/side-effects/`, and the then empty `judge/.scratch/` folder, which did not exist before, was removed.
- The budget bypass ran through a Node module hook in my scratch folder; no repository file was edited. Every stdio server I started was stopped after its case, and I waited on no process with `pgrep`.
