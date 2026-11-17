# Stage 16 validator report: Framespec at ed6e8df (goal wave 1)

**Score: 6.5 / 10.** Wave 1 closed what it set out to close, and I confirmed each closure by my own measurement:

- Cage calls now take 1 to 6 s instead of 25 to 66 s.
- A hole in the skin, a coarse 3 x 3 panel and falsified approach radii all fall below the bar.
- The opening-corner panel that was failed in error now reads correctly.
- The fs-judge21 cache is exact and kept per document, including across memo clears.
- On all twelve designs I built, the product's reported total equals `check-run --suite design`.
- Both new levers (form-found `edge_q_ratio`, and `supports low`) clear their rows when applied.

The score is below review s15's 7 because the goal's test is stricter than the one s15 applied: "an accepted design must be one a fabricator could make as described". Against that test I found the following:

- **Panels off the surface.** A skin on which every panel is 10 mm off the surface, twice the tolerance, is accepted on cages and on patches alike (finding 1).
- **Over-tight form-found panels.** A form-found design is accepted, with `next: design_export`, although its panel grids bend to 0.24 m against the robotic 0.3 m (finding 2).
- **The two pilot cage tasks.** Neither can be completed as asked by following the product's replies. The pavilion's natural layout is refused with a remedy that does not change the count. The ring's `torus_m` builds a ring 17 % too small, and the ring at the asked size is refused over the panel cap (findings 3 and 4).

All figures were taken in the pinned worktree with Node 25.9, at load averages of 4 to 8 from other sessions. In this report, `v/` means `.agent-work/review-s16/v/`. Product calls were driven over stdio by `v/drive.mjs`, one server per case, each stopped at the end of its case. Mutants were scored with the judge's own `scoreDesign` and `loadContext` (`v/score.mjs`, `v/mut.mjs`, `v/mmut.mjs`, `v/stub.mjs`). Where a table says "check-run", the figure is `node judge/check-run.mjs --suite design --input <doc> --profile robotic-forming`; other figures are score.mjs, which agreed with check-run on every document I ran through both. Scratch is in `v/` (about 40 MB).

## 1. Review s15 reproductions rechecked

| s15 # | Case | At ed6e8df (my measurement) |
|---|---|---|
| 1 | Cage call time | **Fixed.** Wall time per call over stdio at load 6. Closed box 6 x 4 x 3: 1.3 / 1.8 / 1.4 s (frame_set / panels_set / design_score). Side-opening box 8 x 5 x 3: 1.9 / 3.2 / 2.7 s. 20 m arcade: 1.4 / 2.4 / 1.9 s. Torus 4/1: 1.2 / 2.2 / 1.9 s. Guide box: 0.9 / 1.3 / 1.5 s. |
| 2a | Panel deleted | **Fixed.** Guide box without P1: 0.548 (cage-watertight 0, divergence 0.394). Torus 4/1 without P10: 0.548. |
| 2b | P1 re-recorded on 3 x 3 | **Fixed.** 0.711, limited by divergence (13.65 mm against 6 mm). |
| 2c | Approach radii x 1.5 | **Fixed.** 0.574 (cage-curvature-flagged 0). `min_radius_m` + 5 %: 0.797. Smaller falsifications are still accepted (Judge gaps). |
| 3 | P265 failed at an opening corner | **Fixed.** The rebuilt side-opening box reads panel-surface-deviation 1. |
| 4 | Ribs overlap at opening corners | **Not fixed; named only.** The side-opening box still scores 0.5609, limited by member-clearance (E20-21 and E21-35, 13.4 mm). `frame_set` now carries a note, but no reply names a change that clears it (finding 3). |
| 5 | Form-found bend radius | **Reply fixed.** The fix20 test's PAVILION shape (12 x 8 m, edges v0 and v1, grid 9 x 7; not the live pilot's 24 x 16), built by calls, names `raise edge_q_ratio from 0.8 to 1 ... (re-run: panel-bend-radius clears, 124 panels)`. Applying it gives **0.942 accepted** with panel-bend-radius 1 (`v/calls/pavfix.json`). The design before the lever is itself accepted, however (finding 2). |
| fs-fix20 | Purlin deflection under `supports: perimeter` | **Lever works.** The shell (24 x 16 net, perimeter) scores 0.664 and names `frame_set supports low (re-run: prelim-purlin-deflection clears)`. Applying it gives **0.973 accepted** (`v/calls/shellfix.json`). |

## 2. Findings, most serious first

### 1. High (judge). A skin with every panel twice the tolerance off the surface is accepted, on cages and patches alike

`v/mut.mjs bulge*` lifts each panel's interior nodes smoothly along the normal by `h · sin(πi/(n-1)) · sin(πj/(m-1))` and leaves the panel edges untouched, so seams, watertightness and members do not move.

| Mutant (robotic-forming) | Total |
|---|---|
| guide cage box, **all 144 panels** bulged 10 mm (`v/mut/guide-doc-bulgeN-0.01_144.json`) | **check-run 0.825 ACCEPT** (deviation row 0.667) |
| Free recipe patch, **all 40 panels** bulged 10 mm (`v/mut/free-doc-bulgeAll-0.010.json`) | **check-run 0.836 ACCEPT** |
| torus 4/1, **all 288 panels** bulged 10 mm (`v/mut/torus-doc-bulgeAll-0.010.json`) | **check-run 0.837 ACCEPT** |
| guide box, 8 panels bulged 12 mm | **check-run 0.855 ACCEPT** |
| closed box, all 198 panels bulged 10 mm | 0.827 accepted |
| guide box, one panel bulged 12 / 16 / 18 mm | **check-run 0.859 ACCEPT** / 0.791 below / 0.757 below |
| guide box, all panels 12 mm; four-edge form-found, all panels 8 to 12 mm | below (0.78; panel-formable) |

A single panel is accepted between 12 and 16 mm off (about 15 mm by interpolation, 3 x the 5 mm tolerance), and a whole skin up to about 11 mm. The blend of 0.4 x mean and 0.6 x min cannot tell one bad panel from all of them. Divergence does not see the fault, because it reads seams and the seams are untouched. Three rows do move:

- **panel-surface-deviation:** 0.667 on the all-panels case. It is critical, but it ramps, so the design is still accepted.
- **kink-angle:** 0.38. It is not critical.
- **panel-claims:** 0.93 to 0.95. It is not critical.

**Fix (judge).** For a row that measures a physical tolerance, a panel beyond the tolerance by more than a stated measurement margin should set `accepted` false. If the ramp stays, at least weight the share of panels over the tolerance, so that 100 % over cannot pass. Add the all-panels bulge on a cage and on a patch as bad suite cases. The owner's rule is never to lower a bar, and none of these fixes lowers one.

### 2. High (judge policy, with the product). An accepted form-found design has panels bent tighter than the shop forms

The fix20 test's PAVILION shape, built by calls (`v/calls/pav.json`: edge_q_ratio 0.8, CHS88.9 ribs 2 m, SHS75 purlins 1.5 m, supports low, sheet AL5005-3.0-1200x2400 at 2.4 x 0.8 m), reads **0.847 in both the product and check-run, accepted**. Its `panels_set` reply names `next: design_export`. panel-bend-radius reads 0.7516, with 4 panels below 0.3 m; the worst is P102 at 0.239 m.

I measured the bending independently (`v/radp.mjs`, normal curvature from three grid nodes against the surface normal). P102's grid bends to **0.240 m**, and the surface under it to 0.068 m. That 0.068 m reading agrees with review s15, which found the free edge itself curving to about 0.07 m. The panel as described cannot be formed by a cell rated for 0.3 m.

The ramp runs from the limit (score 1) to 0.5 x the limit (score 0), the row blends 0.4 x mean with 0.6 x min, and the critical floor is 0.6. A design whose mean is about 0.96 is therefore accepted with panels down to about **0.69 x the minimum forming radius**.

**Fix.** Use the remedy of finding 1 for panel-bend-radius (and member-roll-radius): beyond the limit plus a margin, the design is not accepted. On the product side, when an accepted design still has items past a physical limit, `next` should name the lever, not `design_export`; the lever (edge_q_ratio 1) already exists and works.

**Not a finding: tight readings on cages.** The fuzz turned up four accepted cage boxes with panel-bend-radius under 1: `v/fz/14.json` (P242 at 0.207 m), `fz/6` (P6 at 0.215 m), `fz/34` (P1 at 0.255 m), and the pavilion layout that builds, `pav2s` (P288 at 0.276 m). Measured as above (`v/radn.mjs`), their grids bend to 0.464, 0.565, 2.05 and 0.592 m, and the surface to at least 0.374 m, so those panels can be formed. The judge's 3-point arc includes the curve of the grid lines within the surface, which is large near irregular corners. On cages the row is therefore stricter than the true bending (Judge gaps), and these acceptances are correct.

### 3. High (product). The pavilion pilot cannot be completed by following the replies

Task `cage-pavilion` asks for a 6 x 4 x 3 m body, open underneath, with one large entrance on a long side. I followed the guide's recipe and its spacings (`v/calls/pav*.json`, `v/out/pav*.json`):

| Agent step | Reply | What I measured |
|---|---|---|
| Guide box plus `remove: ["bottom-*", "y0-1-0"]` (div 3-2-1) | `frame_set` refused: 612 panels over the 400 cap; **"increase rib_spacing_m or purlin_spacing_m, or shrink the cage"** | Spacings make no difference. Ribs 6 m with purlins 4 m are refused with the identical **612**, under CHS and SHS sections alike. `panels_set` gives a different count, 588 at "bays of 1.46 m"; this was review s15's side defect and is still there. `design_new` reports two crease vertices where the opening meets the roof edge, with approach radii tightening to 0.245 m. I infer, without tracing it, that the surface tolerance there refines whole edge classes. |
| div 3-2-2 with `y0-1-0` removed (a 1.44 m high entrance) | Built; 0.5598, limited by member-clearance. The note reads "E12-13 and E13-23 at cage vertex 13 overlap ... member-clearance reads 0 for this frame"; the fix reads "separate members outside their shared joint by their oriented outside section dimensions". | No reply names a change. SHS100x100x5.0 ribs with SHS75x75x4.0 purlins on the same layout are **accepted at 0.927** in both the product and check-run (`v/calls/pav2s.json`). |

**Why the SHS frame passes (`v/clash.mjs`).** The geometry is identical under both sections. The centrelines of E12-13 and E13-23 lie 64 mm apart at 0.10 m from the vertex, 80 mm at 0.125 m and 167 mm at 0.25 m. member-clearance exempts a sphere of ra + rb + tol around the joint, using the circumscribed radii: 0.099 m for two CHS88.9, and 0.151 m for two SHS100. The CHS pair needs 88.9 mm and reaches it at about 0.14 m, outside its sphere, so it fails. The SHS pair needs 100 mm across its flats, reaches it at about 0.155 m, and is read only beyond 0.151 m, so it passes by a few millimetres.

The verdict therefore turns on the size of the exempt sphere, not on the meeting angle. Both cases are ordinary coped joints at a 41-degree meeting, so I read the CHS failure as the judge's strictness at narrow angles rather than as a product fault. A reviewer could equally call the SHS pass a thin margin.

**Fix (product).**

- In the cap refusal, test the named remedy before naming it, as the form-found levers are re-run. When spacings do not change the count, name the divisions instead: at div 3-2-2 the opening stops below the roof edge. Report one count from both `frame_set` and `panels_set`.
- Add the pavilion layout to `docs/RECIPES.md`.

**Fix (judge).** Make the exempt joint region depend on the meeting angle, for example (wa + wb) / (2 sin(θ/2)) + tol along each member, so that CHS and SHS at the same node are judged alike. The product can then name a lever that is true for both.

### 4. High (product, teaching). The ring pilot: `torus_m` is the cage's size, and the ring at the asked size is refused over the cap

Task `cage-ring` asks for a ring 8 m across and 2 m thick. The guide's wording "torus_m [ring R, tube r]" leads to `torus_m: [3, 1]`. That ring builds and is accepted at 0.979, but `measurements.bounds_m` is ±3.309 m and z 0.333 to 1.667: **6.6 m across and 1.33 m thick**, 17 % and 33 % under the request. The limit surface shrinks inside its cage, and nothing in the reply relates the measured size to the request. On a box, `box_m` equals the measured bounds, which makes the difference easy to miss.

By trial, `torus_m: [3.5, 1.5]` measures 8.12 x 2.00 m. It is refused over the cap in each of the three tries I made:

| Try | Refused at |
|---|---|
| div 8-4, ribs 3 m, purlins 1.5 m | 576 panels |
| div 8-4, ribs 6 m, purlins 3 m | 480 panels |
| div 6-4, ribs 3 m, purlins 1.5 m | 432 panels |

`panels_set` again reports other counts: 768, 768 and 432. I found no layout of the asked size under the cap.

**Fix.**

- Say in the tool description and the guide that `torus_m` sets the control cage, and give the measured outer diameter and thickness in `design_new`'s reply.
- Alternatively, accept the wanted outer size and solve for the cage.
- Test the cap remedy before naming it (finding 3), and name a sheet or panel width that does fit.

### 5. Medium (judge). The whole-skin closest point misses the right face, reading points on the skin as 50 to 56 mm off

`cageClosest(surface, p)` with no face starts from each face's best 9 x 9 sample and searches only the three nearest faces. I tested it on the product's side-opening box (`v/side-doc.json`), using `v/flat3.mjs`:

- **True distances.** Points on the flat panels P55, P178 and P297 lie exactly on the skin: 0.00 mm when every face is searched.
- **What the search returns.** 55.56, 50.00 and 50.00 mm, on a neighbouring face.
- **Where it is used.** The search feeds `skinDist`, which member-on-skin uses, and the normal in member-clearance. When the reading is over tolerance, member-clearance falls back to a section's half-diagonal.

An over-reading cannot make member-on-skin accept a wrong design, but it can fail a right one, and it changes the clearance route. It is the same kind of miss as the one query fs-judge21 left 46.9 mm above its dense reference.

**Fix.** On a cage, search every face whose sample bound could beat the current best, rather than the three nearest. Add P55's point as a measure case.

### 6. Low (judge). Evasions of load-path and frame layout

| Mutant of the guide box (`v/mmut.mjs`, `v/stub.mjs`) | Total |
|---|---|
| rib E12-13 trimmed **19 mm** short at irregular vertex 12, with its connection moved to the midpoint of the gap | **check-run 0.976 ACCEPT**. This is fs-judge23's "a record can bridge up to twice the tolerance"; a 19 mm air gap at a node is not a detail a fabricator can make as described. |
| purlin `top-1-0:s1` deleted (and from its connections) | **check-run 0.974 ACCEPT**, with only connections-listed at 0.9875. The panels along it lose a carried edge and the purlin spacing becomes 3 m locally; no row reads the spacing. |
| rib trimmed 150 mm, with an 8 mm stub at the trimmed end, laid along the rib or along the outward normal, with and without a connection record | 0.55 to 0.72, rejected by member-overlap or member-clearance. load-path reads the stub as a join, but member-overlap catches every variant I tried. |
| rib trimmed 150 mm with a support at the trimmed end | 0.718, rejected by supports-grounded |

**Fix.** Make a connection record bridge one tolerance, not two. Read the frame's spacing against the recorded `purlin_spacing_m`, or require every panel edge that lies on a frame line to be carried.

## 3. Product total against check-run (item 3)

Each design was built over stdio and exported as `json`, then scored with `node judge/check-run.mjs --suite design --input <export> --profile all`. In every case the product's `design_score` total and verdict equal check-run's for the design's own profile. check-run prints three decimals; score.mjs agrees to four.

| Design | Product | check-run (own profile) |
|---|---|---|
| guide cage box | 0.979 yes | 0.979 ACCEPT |
| closed box 6 x 4 x 3 | 0.9808 yes | 0.981 ACCEPT |
| side-opening box | 0.5609 no (member-clearance) | 0.561 BELOW (member-clearance) |
| arcade 20 x 3 x 2 | 0.7115 no (prelim-span-depth) | 0.712 BELOW (prelim-span-depth) |
| torus 4/1 | 0.979 yes | 0.979 ACCEPT |
| guide box, conventional-2026 | 0.5365 no | 0.536 BELOW (member-shape-allowed) |
| Free patch recipe | 0.9776 yes | 0.978 ACCEPT |
| form-found four edges | 0.9785 yes | 0.979 ACCEPT |
| form-found edge cables | 0.9683 yes | 0.968 ACCEPT |
| vault | 0.9996 yes | 1.000 ACCEPT |
| fix20 PAVILION shape by calls | 0.847 yes (panel-bend-radius) | 0.847 ACCEPT |
| form-found shell, supports perimeter | 0.6639 no (prelim-purlin-deflection) | 0.664 BELOW |

The recipe totals equal the Totals lines in `docs/RECIPES.md`. Replies below the bar name `design_score` as next; replies at or above it name `design_export`.

## 4. fs-judge21: cache and search (item 4)

- **Per document and exact.** `v/cache.mjs` interleaves 60,000 `pointD` reads through `cageSkin` over nine documents, which is more than the 8-entry skin memo. The nine are the guide box, a 9 x 6 x 3 box of the same topology, the side-opening box, a torus, the closed box, a cube, the arcade, a 7 x 4 x 3 box and a 6 x 6 x 3 box. 70 % of the reads lie 2^-1 to 2^-40 from a face corner. Every point and derivative equals the uncached `skinOf(surface, null)` under `Object.is`: **0 of 60,000 differ.**
- **The memo clear.** No real document reaches it: 200,000 corner-biased reads of the side-opening box grow the memo to 3,200 nodes, against a limit of 20,000. To exercise it, I used a copy of `cage.mjs` with `EVAL_MEMO_NODES = 50` (`v/jlib2/`, `v/clear2.mjs`). It went through 200 clears over 5,351 reads with **0 differences**.
- **The search change only lowers distances.** I compared against a copy with `RUN_DOUBLES = Infinity` (`v/jlib/`), on 600 random off-skin points (0.1 to 0.6 m off) per document. On the side-opening box, 4 distances were lower, by up to 40.2 mm, 0 were higher and 596 were equal. On the guide box and the torus, all 600 were equal. One query on the side-opening box stays more than 1 mm above a dense sample under both builds (finding 5).

## 5. Random cages (item 2, `cage-fuzz.mjs`)

As supplied, `cage-fuzz.mjs` builds frames with no panels. Every case scores panel-fits-sheet 0 and doc-wellformed 0.75, and 20 of 30 are refused by the panel cap, so it cannot find a wrong panel. My copy `v/fuzz2.mjs` adds `panels: {sheet: AL5005-3.0-1500x3000, joint_m: 0.01}`, uses robotic-forming only, and spaces ribs at 2 or 3 m.

- **Built.** Of 40 layouts, 21 were refused over the 400-panel cap, 6 were refused as point-joined removals, and 13 built.
- **Accepted.** 5 of the 13 were accepted (#6, 14, 19, 20, 34). Four of those read panel-bend-radius under 1, and three that I measured are the judge's in-surface reading (finding 2, "Not a finding").
- **Rejected.** Every layout with a wall face removed was rejected: #17, 26, 30, 33 and 36 on member-clearance, and #11 (three walls removed) on prelim-purlin-bending. #25, with the bottom removed only and CHS168 sections on a 4 x 4 x 2 box, also read member-clearance 0.
- **Divergence.** Four side-opening layouts read divergence under 1 (#17, 26, 30, 36). I measured gaps of 110 mm on #17 and 135 mm on #26, where a corner-only flat panel at an opening spans a whole column of its face beside 5-node double panels on the next face (`v/fz/26.json`, P313 | P347). The flat panel itself is 8.8 mm off the skin. These layouts are rejected in any case, and I did not establish whether the gap is the product's or the pairing's.

## Judge gaps

- **Physical-limit rows that ramp.** panel-surface-deviation, panel-bend-radius and member-roll-radius are critical but ramp, so they accept items beyond the limit: about 3 x the tolerance on one panel or 2.2 x on every panel, and down to about 0.69 x the forming radius (findings 1 and 2).
- **Bend radius on cages.** panel-bend-radius reads the full 3-point arc of grid lines, including their curve within the surface. Near irregular corners this reads 0.207 m where the panel bends to 0.46 m. This is strict, not lenient, but it penalises formable panels and may fail correct designs.
- **Exempt joint sphere.** member-clearance sizes its joint exemption by the circumscribed section radius, not the meeting angle. CHS and SHS frames on the same layout get opposite verdicts (finding 3).
- **Whole-skin closest point.** It searches three faces and over-reads points on the skin by 50 to 56 mm (finding 5).
- **Curvature read-out.** cage-curvature-flagged accepts `min_radius_m` falsified by up to 4.5 %: 0.819 at +4.5 % (check-run ACCEPT), 0.842 at -4 %. The tolerance is 1 % and the ramp runs to 10 %.
- **Load path and spacing.** A connection record bridges twice the node tolerance, and a deleted purlin is not read (finding 6).
- **Bulge cases.** There is no bad case for a smooth interior bulge, or for a whole skin offset between untouched seams.

## What I could not verify, or did not do

- **Live Claude Code pilot runs.** I scripted both cage tasks the way an agent would, with variants; I did not run an agent.
- **The live form-found pilot.** I did not rebuild it at 24 x 16 (154 panels), because its calls are not in this worktree; I used the fix20 test's shape.
- **Judge checks not re-examined.** The kink allowance at concave crease corners (fs-judge22's note), and the `supports: perimeter` frame model itself. I measured only that the product's lever around the model works.
- **Repository suites.** Selftest, lint, mutate, the stage suites and the product tests were not run.
- **The opening-corner seam gaps.** Whether the 110 to 135 mm divergence gaps on side-opening fuzz layouts are product geometry or seam pairing.
- **Cause of the 612-panel count.** That it comes from the crease vertices is inferred, not traced.
- **Timing.** All times are wall times at load 4 to 8, not on an idle machine.

## Side effects of this review

- **Files written.** I wrote `review/s16-validator.md` and files under `.agent-work/review-s16/`.
- **Files moved.** `check-run` created `judge/.scratch/` (its selftest cache) and `.agent-work/judge-preview-fixture/`, both gitignored. I moved each of them into `.agent-work/review-s16/trash/side-effects/` after each batch.
- **Checks.** Nothing was deleted. `git status --porcelain` is empty outside the ignored `.agent-work/`. Every server and script I started has exited.
