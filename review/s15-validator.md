# Stage 15 validator report: Framespec at 81fbfac

**Score: 7 / 10.** The cage product is geometrically honest by my own measurement. An independent Catmull-Clark kernel, which I wrote from `cage-contract.md` alone, matches every panel grid node the product places at a dyadic parameter to 2.4e-15 m, matches area to 1e-6 relative, and matches volume, bounds, openings and handles on every cage I built. Panel edges coincide across faces, members lie on the skin and supports sit where the contract says. The five review s14 reproductions I re-ran are fixed, and fs-fix18's splits are within tolerance by a dense closest-point measure, with no other panel moved. Against that:

- **Time.** Cage calls run 25 to 66 s on ordinary inputs, with no estimate and no refusal.
- **Holes the judge accepts.** The cage judge accepts a skin with a hole in it, and a coarse panel 13 mm off the surface.
- **Opening corners.** The judge fails a correct panel at an opening corner, and the product lays two members into each other at the same corners.
- **The pilot.** No reply tells the agent the one-field surface change that clears the bar.

All figures were taken in the pinned worktree with Node 25.9, on a shared machine at load averages 5 to 14. Product calls ran through my stdio driver, `.agent-work/review-s15/v/drive.mjs`, with one server per case, each stopped when its case finished. The driver reads wall time and, from the second batch on, the server's CPU time from `ps`. Scratch is in `.agent-work/review-s15/v/` (42 MB). The product before fs-fix18 (29766cd) is a `git archive` extract in `.agent-work/review-s15/base/`. Designs were scored with the judge's own `scoreDesign` and `loadContext` (`v/score.mjs`, the scorer that `check-run` and the fix18 tests use). One full `check-run --suite design` was run on the cube cage (`v/cr-cube.txt`), and it agrees with `score.mjs`. I switched to `score.mjs` because `check-run` spends minutes on its fast selftest first.

## Review s14 reproductions rechecked

| s14 # | Case | At 81fbfac (my measurement) |
|---|---|---|
| 1 | Gentle 8 x 5 patch with P8 (or P19) re-recorded on 3 x 3 exactly on S | **Fixed on patches.** P8 3 x 3 now scores 0.713, below the bar: the seam row reads P8 \| P9 at 11.44 mm against a 6 mm limit, and deviation reads 10.5 mm. P19 3 x 3 scores 0.704. The rebuilt pilot 2 (60 panels) stays accepted at 0.971. **Not fixed on cages** (finding 2b): the seam rows are n/a there. |
| 2 | Tolerance test missing cell-edge sag (pilot 2 P3/P56 5.82 mm; h 8 x 5 P10/P57 5.68 mm) | **Fixed.** By my dense closest-point measure (`v/devcheck.mjs`: 7 x 7 bilinear samples per grid cell, Gauss-Newton projection onto the product surface), the base build has 2 panels over 5 mm (5.847 and 5.681 mm). The build at head has none: pilot 2 reaches at most 3.57 mm, and h 8 x 5 (both profiles) at most 4.92 mm. |
| 3 | A frame remedy that builds with panels unformable | **Fixed in the message.** Over stdio, the 4 x 4 checker under conventional-2026 at 1 m now names `rib_spacing_m and purlin_spacing_m to 0.5 (re-run: 72 panels)`. fs-fix18's own test builds that remedy and finds 0 unformable. I did not rebuild it over stdio. |
| 4 | Panel-count refusal overshooting the nearest width | **Fixed.** The conventional pavilion at 0.22 x 1.5 m is refused with `454 panels at about 0.0625 s each ... set max_width_m to 0.6: 184 panels, 16 moulds, 19.2 s` (the net-scaled per-panel figure, and a nearer width than before). |
| 5 | Stub `cage.curvature` naming the wrong vertex | **Fixed.** `cageFlagSweep()` reports 224 flagged corners and 0 wrong. |
| 6 | `cage-normal-agreement` failing correct products | **Not re-verified.** The row was rewritten against a second-route reference (`cageApproachCheck`), but the contract inputs that produced s14's failures (extrude, crease) are refused by the product today, so I could not build them. |

## Findings, most serious first

### 1. High (product). Cage calls run 25 to 66 s with no estimate and no refusal

None of the patch and form-found budget machinery applies to cages. Each cage tool call re-scores the design, and scoring dominates. Every case below was built with the guide's own recipe (free's calls, ribs 3 m, purlins 1.5 m, robotic-forming; `v/mk.mjs`, logs in `v/batch1.log`):

| Cage (surface) | frame_set | panels_set | design_score | Verdict |
|---|---:|---:|---:|---|
| Guide recipe: box 6 x 4 x 3, div 3-2-1, bottom removed | 19.5 s wall | 14.7 s | 13.7 s | accepted 0.978 |
| **Same box, closed** (no `remove`) | **25.9 s wall** | **29.9 s** | **29.2 s** | accepted 0.980 |
| **Box 8 x 5 x 3, div 4-3-2, bottom and two y0 faces removed** | **49.2 s wall** | **61.4 s** | **66.5 s** | below, 0.555 |
| **Box 20 x 3 x 2, div 7-1-1, bottom removed** | **50.5 s CPU** | **53.7 s CPU** | **53.8 s CPU** | below, 0.710 |
| Torus 4/1, div 6-4 | 4.5 s | 6.0 s | 5.6 s | accepted 0.978 |
| Box 4 x 4 x 4, div 1-1-1, bottom removed | 1.6 s CPU | 1.9 s CPU | 0.5 s CPU | accepted 0.974 |

The long box is a single-bay arcade, and its CPU times are exact. The other rows are wall times at load 5 to 7, so they overstate CPU by perhaps 10 to 30 %, which still leaves the closed box over 20 s. The only guard is a panel-count cap of 400. It refused an open torus (`R 5, r 1.5, div 8-4, remove ring-0-*`) but stopped none of the calls above.

A side defect of the cap: the refusal of the same design names 504 panels at `frame_set` and 736 at `panels_set`.

**Fix.** Give cage calls a time estimate fitted to these timings, so the call is refused with a remedy (wider spacings) before it runs. Alternatively, cache the judge's cage refinement between the rows of one score, since a closed 6 x 4 x 3 box should not cost 30 s. Pin the closed box, the side-opening box and the 20 m arcade as timing cases.

### 2. Medium (judge). Cage documents with a hole in the skin, or a coarse panel off the surface, are accepted

I mutated documents the product built and scored them (`v/mut.mjs`, `v/score.mjs`; documents in `v/mut/cube/` and `v/mut/torus/`):

| Mutant | Rows that move | Verdict |
|---|---|---|
| **Closed torus, one panel deleted** | cage-watertight 0 (1.97 m unmatched), panel-overlap 0.969 | **accepted 0.928** |
| **Open cube, one panel deleted** | cage-watertight 0, panel-overlap 0.872; panel-coverage stays 1 | **accepted 0.886** |
| **Open cube, one panel re-recorded on 3 x 3 (nodes exactly on S)** | panel-surface-deviation 0.677 (13 mm) | **accepted 0.836** |
| Cube, approach radii x 1.5 | cage-curvature-flagged 0 | accepted 0.950 |
| Cube, `min_radius_m` + 5 % | cage-curvature-flagged 0.556 | accepted 0.964 |
| Area + 3 % | cage-honest 0 (critical) | below 0.563 |
| Face label swapped, grid transposed, skin scaled 0.4 %, all panels 3 x 3, members 20 mm off, one support | deviation, overlap, clearance and load-path rows | all below |

(a) **Watertightness is weight 3 and not critical.** A closed body with a missing panel therefore passes, and panel-coverage does not see the hole either. The contract (section 6) states watertightness as a property of the product, not a preference.

(b) **On a cage the divergence (seam-gap) row is n/a**, because the contract makes the rationalisation rows n/a. A coarse panel 2.6 times the tolerance off the surface therefore passes on deviation's 0.4-mean ramp alone, which is s14 finding 1 returning on cages. On a patch, the same mutation now falls (s14 table above).

(c) **Falsified curvature read-outs are accepted.** cage-curvature-flagged has weight 2 and is not critical.

**Fix.**

- Make cage-watertight critical, or make panel-coverage read unmatched edge length on cages.
- Run the seam-gap reading on cage panels. Shared edges coincide in honest products (finding 5), so it costs nothing on them.
- Consider making cage-curvature-flagged critical, as cage-honest is, since both rows check that the recorded measurements are true. Add the torus with a panel deleted, and the cube with P1 on 3 x 3, as bad suite cases.

### 3. Medium (judge, fs-judge20). panel-surface-deviation fails a correct panel at an opening corner

On the side-opening box (8 x 5 x 3, div 4-3-2, bottom, `y0-1-0` and `y0-2-0` removed), the judge reads P265 (face `y0-3-1`, uv [0, 0, 0.25, 0.333]) 9.2 mm off the surface. `v/p265.mjs` reproduces this exactly: measured against the limit surface of its own face only, the panel's facet reads 9.10 mm. The worst point lies on the panel edge along s = 0, halfway between the opening-corner node and the next node. Measured against the whole limit surface, the same facet is 0.63 mm off at worst, and that worst point is 0.07 mm off.

At the concave opening corner, the face-boundary curve bends sharply, so the chord between two edge nodes leaves face `y0-3-1` and runs over the neighbouring face. The neighbour's panel shares the same chord, so the skin is continuous and on the surface. `cageClosest` with `{face, rect}` (judge/lib/surface.mjs, line 38) confines the search to the panel's own face, and so reports the chord's distance from the curve as if it were distance from the skin. My dense measure (`v/check.mjs`) puts every double panel of this design within 4.2 mm.

**Fix.** On cages, measure the deviation against the whole limit surface, or the face plus its one-ring, rather than the panel's own parameter rectangle. Add this panel as a good case.

### 4. Medium (product). Members on two cage edges run into each other at an opening corner

On the same design the judge's member-clearance row scores 0 and limits the design at 0.555. Ribs E20-21 and E21-35 meet at the opening-corner connection (-1.667, -2.5, 1.25) and overlap by 13.4 mm outside the joint sphere. Both lie on interior cage edges that end at the corner vertex. Under the corner rule `(A + 4P + B)/6`, their limit curves leave that vertex at a narrow angle. I take the judge's row to be right here, since the members do run alongside each other. The product, however, lays them without a check and returns `next: panels_set`, and nothing tells the agent that removing a single face from a wall creates this. Every side opening will behave the same way, while openings at the bottom (the guide recipe) do not.

**Fix.** At an irregular boundary vertex, stop the frame lines that meet it at a common node ring, or trim them where they come within section clearance of each other, and pin the side-opening box. If that is out of scope, at least refuse or warn at `frame_set`.

### 5. Low (product, pilot item). The form-found pilot is below the bar for a reason no reply can fix by panels, and no reply names the change that works

I re-ran `pilot-formfind-below/calls.json` over stdio and got 154 panels and 0.723, limited by panel-bend-radius. `v/pilotcurv.mjs` compares each panel grid's three-point arc radius with the surface's own principal radius, sampled 9 x 9 over the panel by finite differences on the product surface:

| Panel (uv) | Grid arc3 radius | Surface minimum radius |
|---|---:|---:|
| P16 [0, 0.441, 0.102, 0.559] (free edge u0) | 0.155 m | 0.073 m |
| P13, P19, P136, P139, P142 | 0.155 to 0.157 | 0.069 to 0.073 |

Panels under 0.3 m: 14 by the grid and 18 by the surface. The row is therefore right, and if anything lenient. The surface itself curves to about 0.07 m along the sagging free edges, so no `panels_set` width can bring it within the robotic 0.3 m. I did not find the 0.025 m figure the brief quotes; my closest reading is 0.068 m. The reply's fix reads `flatten the curve, or end the panels at a crown ring`, a crown ring means nothing on a form-found net, and the reply's `next` is `design_export` while the design is below the bar.

One field works. The same `design_new` with `edge_q_ratio` 3 (from 0.8) builds 162 panels **accepted at 0.974**, and with 6 it builds 176 panels at 0.974 (`v/out-pilotfix.json`). Supporting all four edges instead goes below the bar on prelim-span-depth (12 m purlin spans).

**Fix.** On a form-found surface, when panel-bend-radius limits the score and the tight radius lies along a free edge, the fix should name the surface levers: raise `edge_q_ratio` to tension the free edges, or support that edge. The product could test whether the larger `edge_q_ratio` clears the radius, as the other remedies are re-run. Do not offer `design_export` as next on a design below the bar.

## Cage product checked by independent computation

`v/cc.mjs` builds the cage from the contract tables, refines it with the stated rules while tracking each original face's (s, t), and applies the limit masks. `v/check.mjs` compares this with an exported document (summaries in `v/out-*.json`; the check reruns in about 10 s per design):

| Cage | Cage replay | Area: product / mine | Panel nodes at dyadic params | Max facet deviation (dense) | Panel edges unmatched | Supports |
|---|---|---|---|---|---|---|
| Guide box (open) | equal | 63.487828 / 63.487871 | 400 nodes, 1.4e-15 m | 3.79 mm | only the bottom loop | 30 = every node within 0.05 m |
| Closed box 6 x 4 x 3 | equal | 73.152252 / 73.152344; volume 51.871262 / 51.871323 | 550 nodes, 1.4e-15 | 3.73 | 0 (closed) | 18 = all, footprint 3.3 x 1.3 m |
| Torus 4/1, 6-4 | equal | 79.234757 / 79.234697; volume 23.557174 / 23.557173 | 2400 nodes, 1.9e-15 | 4.03 | 0 | 36 = all, at z 0.333 |
| Side-opening box | equal | 94.360674 / 94.360667 | 2050 nodes, 2.4e-15 | 4.20 | flat/double edge pairs only (see note) | 35 = all |

- Bounds, openings, handles and closedness agree in every case. Remove-only inputs behave as the contract says: two opposite holes give two openings and 0 handles; a separate-bodies removal, a point-pinch removal and a cage over 400 faces are each refused with the contract's teaching form; `extrude` and `crease` are refused as unknown arguments.
- Note on the side-opening box: its 42 flat panels have corner-only edges, so my node-by-node edge match reports them against their 5-node double neighbours. Their corners do coincide; I did not measure the gap along those flat-to-double edges.
- **Wrong products found:** finding 2. **Correct product failed:** finding 3.
- The torus's limit surface stands at z 0.333 on a cage that touches z 0. The product supports it there, which is the contract's rule, but an agent reading the guide's "stands on z = 0" may not expect it.

## The owner's delegated decisions

- **Seam gap critical:** sound on patches (s14 finding 1 is now caught), but it does not reach cages (finding 2b).
- **Steep v-split only where supported and formable:** no change found. checker 4 x 4 robotic at 1 m is refused identically at head and base.
- **Stage 9 accepted on robotic-forming with cage panels unrationalised:** acceptable for geometry. It also switches off the seam row on cages, which should be restored separately (finding 2b).
- **Closed bodies supported at their lowest 0.05 m:** implemented exactly. On the closed box this gives an 18-node patch of 3.3 x 1.3 m under a 5.8 x 3.8 m body; the load path holds by the preliminary rows. A sphere-like body would give a single node, and the decision should state a minimum support footprint.
- **Local refinement instead of Stam:** exact to rounding by my kernel. The cost is in scoring, not evaluation (finding 1).
- **Hard creases only:** not testable, because crease is refused today.

## fs-fix18 (item 5)

The six changed builds are pilot 2 (2 entries), h 8 x 5 robotic and conventional, and the weights-12 control (2 entries). Pilot 2 and h 8 x 5 (both profiles) are within tolerance by my dense measure (worst 3.57 and 4.92 mm, from 5.85 and 5.68 mm before). In each case exactly 2 panels were removed and 4 added; the other 56 or 64 panels are unchanged in uv and grid, and gentle is unchanged in all 48 panels. I did not rebuild the weights-12 rational patch (129 to 131 panels) or the two former builds that are now refused.

## Judge gaps

- Watertightness and the curvature read-out are not critical on cages (finding 2).
- The deviation row is confined to a panel's own face (finding 3).
- No cage case for side openings, closed boxes, timing or panels deleted.
- The deviation ramp (0.4 mean, 0.6 minimum) still lets one panel at 2 to 2.6 times the tolerance through, now only on cages.

## What I could not verify

- Extrude, crease and higher-valence cages, and therefore s14 finding 6's rewritten normal row, because the product refuses those inputs.
- Timing on an idle machine. The closed and side-opening boxes are wall times at load 5 to 7, and the arcade is CPU on one run.
- The weights-12 patch and the refusals that fs-fix18 reports as new.
- The fs-fix18 checker remedy at 0.5 m over stdio; its own test builds it.
- The physical behaviour of panels whose shared edge is a chord across a face boundary (finding 3). I measured only distance to the limit surface.
- The 0.025 m radius the brief quotes for the pilot (I read at least 0.068 m).
- Selftest, lint and the stage suites, which write outside the permitted folders.

## Side effects of this review

I wrote `review/s15-validator.md` and files under `.agent-work/review-s15/`: `v/` and `base/` (21 MB). Scoring created `judge/.scratch/` and `.agent-work/judge-preview-fixture/`, both gitignored, and I moved both into `.agent-work/review-s15/trash/side-effects/`. Nothing was deleted. `git status --porcelain` shows nothing outside the ignored `.agent-work/`. Every server and script I started has exited. A `check-run --suite stage --package fs-panel` process seen at the end runs from the main checkout and is not mine. I waited with `kill -0` and file checks only.
