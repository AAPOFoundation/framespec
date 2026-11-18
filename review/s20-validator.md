# Stage 20 validator report: Framespec at 435a44a (fs-judge31, fs-judge32)

**Score: 7 / 10.** Review s19's four findings are fixed by my own measurement, and over about thirty designs I found no wrong design the judge accepts with a clear margin. The score is half a point above s19's 6.5, and held below 8 by one medium finding: fs-judge31's near-straight-part rule reads the crown of a smooth arch that stands on footings as a simply supported beam, so it refuses honest free shells with a figure (1.66 to 1.76 of the limit) that an independent analysis of the same purlin alone, on pinned footings, puts at 0.04 to 0.08 (finding 1). This is a reach finding, not a soundness one: it refuses, it does not accept. The three newly refused pilot shells are false refusals on pinned footings. Of the three refused cage-pavilion pilot exports, under the grillage reading the orchestrator kept, 000557 is a true refusal, 001426 sits at the limit and 002146 is a false one; against the whole frame all three are over-read 3.6 to 9.6 times (section 3).

All figures were taken in the pinned worktree with Node 25.9. `v/` means `.agent-work/review-s20/v/`.

- **Product calls.** `v/drive.mjs` drives the product over stdio, one server per call list (`v/calls/`, replies in `v/out/`, workspaces in `v/ws/`).
- **Mutants and judge readings** are scored in process through the judge's own `loadContext` and `scoreDesign` (`v/lib.mjs`, `v/p1.mjs`, `v/p2.mjs`).
- **An independent structural oracle, written for this review.** `v/fe3d.mjs` is a linear 3D frame analysis of a whole exported frame: 12-dof beam elements on every member at 0.4 m or finer, nodes at every member crossing (the judge's `memberContacts` points) and support, supports pinned, roof load (the judge's `roofLoad` kPa) from each panel's plan area to its four corners' nearest nodes, plus member self-weight. Two joint models bracket the truth: **rigid** (every crossing a moment joint, torsion J = Ix + Iy) and **bolted** (each judge line continuous, crossings between lines tied in translation only). Deflection is read for each judge stretch or arch part relative to the chord of its ends, against chord / 250. `v/fe2d.mjs` is the in-plane version for one member line, with pinned or pin-and-roller ends.
  - Checked against hand results: a straight 6 m SHS50 beam reads 115.26 mm against 5wL^4/384EI = 115.27 mm; a single arch gives the same figure in fe2d and fe3d (0.30 and 0.31 mm); two crossing beams read the same under rigid and bolted joints (17.94 and 17.97 mm).
  - One pitfall, corrected before any figure below: a tie stiffness of 100 times the largest diagonal spoiled the unpivoted band solver (15.6 mm for 17.9). Ties are now 1e-3 of it, and 1e-2 gives identical figures.
  - Bolted mode is meaningless where a frame relies on a moment knee (the barn's eaves, the half-revolve's ring ends), where it reports mechanisms; there only the rigid figure is used.

## 1. Review s19 findings rechecked (brief item 1)

| s19 # | At 435a44a (my measurement) |
|---|---|
| 1 High: portal head read as an arch | **Fixed.** `v/calls/pavw-12.json` (box_m [12,4,3], whole y0 wall removed, `supports: low`) reads **0.7114 refused** (was 0.8731), and pavw-10 and pavw-8 read 0.7146 and 0.7179. By fe3d the 12 m head deflects 98.9 to 106.1 mm against 46.4 mm with bolted crossings (2.13 to 2.29) and 42.1 to 68.9 mm with rigid joints (0.91 to 1.48), so the refusal is true. s19's statement that "no knee can do better than fixed ends" ignored the roof grid sharing the load: with rigid joints the whole frame does better than a fixed-ended head. |
| 2 Medium: drum without its joint ring | **Fixed.** `v/item1.mjs`: drum minus `ring-2` with counts removed or rewritten reads 0.5831 (panel-support 0, 16 fold sides); cone minus `ring-1` 0.5835 (16 edge sides); form-found minus `rib-1` 0.7126; Free minus `rib-1` or `purlin-7` 0.6422. The honest smaller frames (Free and form-found minus `rib-4`, records rewritten) stay accepted at 0.9771 and 0.9781, as s19 judged right. A residual below 30 degrees is finding 2. |
| 3 Low: cage purlin floor | **Fixed to 1 mm.** `v/item3.mjs` lowers the record as far as connections-listed allows: entrance, box and trunk now lose 0.001 m of width on 98, 90 and 251 stretches (they lost up to 0.264 m), and the worst wL^4/I falls by 0.08 %. On ent324 the floor falls from 0.771 to 0.750 m, which is fs-judge31's stated residual (the record is 21.5 mm over every cell the members make). |
| 4 Low: other spellings of a second cage copy | **Fixed for every spelling s19 named** (`v/pv.mjs`). Three binary or nested spellings still pass (finding 3). |

## 2. Findings, most serious first

### 1. Medium (judge; reachable over MCP with default settings). A smooth arch's crown is read as a simply supported beam, so honest free shells on footings are refused with a figure the frame does not reach

**Reproduction.** The three pilot garden shells fs-judge31 newly refuses: `~/Worktrees/framespec-scratch/pilot/free-B-033052`, `-151222` and `-195804` (`ws/designs/garden-shell/exports/latest/design.json`, read only). `node v/p1.mjs <design.json>` reads 0.7924, 0.7969 and 0.7664, each limited by prelim-purlin-deflection through an arch part.

**What the judge reads** (`v/p2.mjs`). Each SHS50x50x3.0 purlin (`purlin-2`, `-11`, `-13`) is one line from footing to footing, level 0, held only at its ends (12 supports on rib-1; the crossing ribs are level 0 too, so under the grillage reading they hold nothing). Its one stretch is a 6.0 m arch, rise over chord 0.091. fs-judge31 then takes the 4.22 to 4.40 m crown part and reads it as a beam simply supported at points where nothing supports it:

| Shell | Judge's part | Part reading | fe2d, that purlin alone, ends pinned | fe2d, one end on a roller (no thrust) | fe3d, whole frame (rigid / bolted) |
|---|---|---|---|---|---|
| 033052 | purlin-2, 4.22 m, width 0.683 | 28.3 / 16.9 mm (1.68) | 2.0 / 24.0 mm (0.08) | 116.3 / 24.0 mm (4.8) | 0.02 / 0.02 mm |
| 151222 | purlin-2 (its mirror purlin-13 reads the same), 4.40 m, width 0.582 | 29.3 / 17.6 mm (1.66) | 1.3 / 24.0 mm (0.05) | 101.7 / 24.0 mm (4.2) | under 0.05 mm |
| 195804 | purlin-2, 4.27 m, width 0.699 | 30.1 / 17.1 mm (1.76) | 0.9 / 24.0 mm (0.04) | 118.6 / 24.0 mm (4.9) | 0.1 / 0.2 mm |

(The purlins alone in fe3d, ribs removed, read 1.42 mm on 033052, agreeing with fe2d.)

**Why this is a false refusal and not a conservative one.** It holds under the kept grillage reading, since the purlin alone, with no help from the ribs, already passes. `judge/lib/prelim.mjs` lists arch thrust as "not covered" and reads every arch stretch by span over depth alone, so the judge takes no position on whether a footing holds thrust. On pinned footings the purlin deflects 0.04 to 0.08 of its limit on its own and nearly nothing inside the frame. If the footings did not take thrust, the same purlin would deflect 4.2 to 4.9 times its limit, worse than the part reading, and the arch row would be wrong too. The part figure is a bound in neither case. The fix text the reply then gives the agent ("deflects 28 mm against 17 mm ... shorten the span ... or use a deeper section") is untrue for the design in hand.

**Which way the verdict goes** therefore depends on the footing, which no row reads; for a garden shell on footings the pinned reading is the ordinary one. **Who reaches it.** An agent with the MCP tools and defaults, building a "garden shell" (the `free` pilot task): fs-judge31 lists the pilot dropping from 13 to 10 accepted exports of 20, and two more lowered (021616 to 0.8191, 091733 to 0.886).

**Brief item 2a: the vertical rise is not the cause.** These are crown parts, where vertical and perpendicular rise agree, so measuring rise perpendicular to the chord would change none of these refusals. Flank parts are long (the 16 m and 20 m semicircular vaults `v/calls/bigv16.json` and `bigv20.json` read their worst part at 56 degrees, 6.84 and 8.55 m), but loaded by cos^2 of their slope they refuse nothing on their own in what I built: the 12 m vault on SHS100 ribs (`v12100`) is accepted at 0.9126 with fe3d at 0.77 to 0.88, and the vaults whose flank parts read over 1 are refused by span over depth anyway and fail fe3d by 2.3 to 7 times. Perpendicular rise would make the reading more consistent with the rule's own word ("near-straight"), but it is not what refuses honest designs.

**Proposed fix (judge).** Replace the part heuristic, for each arch stretch, by an in-plane frame analysis of the stretch itself: beam elements along the line, pinned at the held points that bound it, under the judge's own load over the tributary width, read against chord / 250. `v/fe2d.mjs` is 40 lines and needs no dependency. Measured on the cases that matter:

| Case | Part rule (fs-judge31) | In-plane pinned analysis, width 0.33 m (judge) / 1 m | fe3d whole frame, bolted |
|---|---|---|---|
| Free shells, crown purlins | 1.66 to 1.76, refused | 0.04 to 0.08 at the judge's width | about 0 |
| Pavilion 12 m (pavw-12), head | 5.07, refused | 1.38 / 2.97 | 2.13 |
| Pavilion 10 m, head | 2.80, refused | 0.85 / 1.83 | 1.56 |
| Pavilion 8 m, head | 1.27 | 0.48 / 1.03 | 0.93 |
| Pavilion 6 m (lever 191734), head | 0.49 | 0.23 / 0.49 | 0.42 |

It keeps s19's 12 m refusal at the judge's tributary, and tracks the whole frame at the 10 m case once the head's width takes the roof lines that end on it (section 4). Not run on the fixtures or a sweep.

### 2. Low (judge; reachable by an author). A wall-to-roof fold under 30 degrees, with its ring deleted, is accepted with bare fold seams

**Reproduction.** `v/calls/drum25.json` is the drum with its roof at 25 degrees to the wall (`{start:[3,0], segments:[{to:[3,1.5]},{to:[2.155,3.313]}]}`), exported at 0.9991. `v/fold25b.mjs` deletes the 16 pieces of `ring-2`, removes `frame.counts` and raises `frame.rules.purlin_spacing_m` and `spec.frame.purlin_spacing_m` to the measured 3.5 m: **0.9989 accepted**, panel-support 1 with 0 uncarried sides. With counts removed but the spacing left, connections-listed refuses it (0.5831). The 63-degree drum under the same edit reads 0.5831 (16 fold sides).

**Why.** `lib/skin.mjs foldLines` takes a profile joint as a fold only past `frame.kink_deg` (30 degrees), the angle past which the judge reads two members as two lines. Below it the rafters run through the joint as one line, nothing runs on past a seam's end, and the seam is neither edge nor fold. Honest exports carry bare interior seams of 9 to 10 degrees (s19 section 3a), so the fold threshold has room below 30.

**How serious.** An author must remove the counts and rewrite both the rule and the spec bound. The sheets meet across a 25-degree crease with an edge supported only at rafters 1.18 m apart, the same span as an honest bare seam, so the structural fault is in the crease, not the span.

**Fix.** Give the fold its own threshold (`frame.fold_deg`, for example 15 degrees, between the 10-degree honest seams and the kinks), and re-run the sweep.

### 3. Low (judge). Three binary or nested spellings of a second cage copy pass the preview's one-copy rule

`v/pv2.mjs` splices into the guide box page and reads `previewCage`. Caught: `node_marks`, a fake member or panel carrying the vertices, vertices appended to a member, translated, doubled, mirrored, polar, delta-coded, integer-and-fraction, inch, and doubled `cage.vertices` (the last by the `vertices` rule). **Passing with `failed: []`:**

- the 24 vertices as a hex string of float64;
- as base64 of big-endian float32 (little-endian base64 is caught);
- as a nested gzip-base64 string, which is the page's own payload encoding.

**Fix.** Decode a string that is valid hex, base64 or gzip-base64 of either byte order before pooling its numbers, or fail the page on any string over a few hundred characters outside the sanctioned fields.

### 4. Low (judge gap). The Free recipe's corner-supported grid relies on rigid crossings that no row reads

`v/calls/free.json` (the RECIPES.md Free patch, four corner supports, CHS88.9 ribs and purlins at 1.12 m) is accepted at 0.9776 with every beam row n/a (every line is an arch). fe3d reads its crown at 2.0 mm (0.09) with rigid crossings and 25.3 to 27.3 mm against 24 mm (1.05 to 1.14) with bolted crossings; with `rib-4` deleted and the records rewritten (accepted at 0.9771) it is 28.2 mm (1.18). A quadrilateral grid without bracing carries load as a shell only through moment-rigid crossings. The margin is small and depends on the joint, which the document does not state. **Fix:** a sentence in the fabrication outputs that crossings on a grid shell must be moment-rigid, or a judge row that reads the grid's in-plane shear stiffness. Every other honest design I ran through fe3d reads 0.25 or less with bolted crossings, apart from the cage roofs in section 3.

## 3. Pilot refusals (brief item 3)

**Free shells 033052, 151222, 195804: false refusals by measurement** (finding 1).

**Cage pavilions 000557, 001426, 002146** (`~/Worktrees/framespec-scratch/pilot/cage-pavilion-B-*`, read only). The judge reads each roof line, which runs down one side wall, across the roof and down the other, as an arch whose flat part is a simple span with no hold at the crossing roof lines (the kept grillage reading). I measured each refused line twice: alone, as an in-plane frame pinned at its two feet at the judge's own width (`v/portal.mjs`, so under the grillage reading), and inside the whole frame (fe3d):

| Export | Judge's worst (an arch part) | Total | That line alone, pinned feet, judge's width | Whole frame, rigid / bolted | Verdict |
|---|---|---|---|---|---|
| 000557 (box [6,4,3], SHS) | top-1-1:s1, 5.71 m, 132.0 / 22.8 mm (5.78) | 0.7109 | 54.1 / 24.0 mm (2.25) | 0.44 / 0.60 | true under the grillage reading; over-read 9.6 times against the bolted frame |
| 001426 (box [7,5,3.5]) | top-1-1:s1, 6.66 m, 68.0 / 26.7 mm (2.55) | 0.7214 | 27.9 / 28.0 mm (1.00) | 0.16 / 0.27 | at the limit under the grillage reading; over-read 9.4 times |
| 002146 (box [7,5,3.8]) | top-2-0:s1, 6.61 m, 47.8 / 26.4 mm (1.81) | 0.7728 | 20.9 / 28.0 mm (0.75) | 0.37 / 0.50 | **false even under the grillage reading**: the part rule ignores the portal knees (finding 1's mechanism) |
| lever 195306 (`v/calls/pavlow-195306.json`, SHS50) | top-1-1:s1, 6.14 m, 202.1 / 24.5 mm (8.23) | 0.7131 | 88.2 / 26.0 mm (3.39) | 0.18 / 0.30 | true under the grillage reading; over-read 27 times |
| pavw-8 | top-1-0:s2, 7.42 m, 67.4 / 29.7 mm (2.27) | 0.7179 | 24.5 / 32.0 mm (0.77) | 0.54 / 0.97 | false under both readings; the whole frame is at the limit through the head |

Against the whole frame with bolted crossings the judge over-reads these roofs by 2.3 to 27 times. The grillage reading is the orchestrator's decision and is not counted here as a finding; the cost it carries is that the cage-pavilion pilot goes from 4 to 0 of 7 exports, while the levers keep two of three. The 002146 and pavw-8 refusals would follow finding 1's fix.

## 4. The head's tributary, the stated limitation

**Classed: low; no false acceptance found.** The judge loads the head over 0.33 m (half the distance to the first parallel roof line) and ignores the reactions of the roof lines that end on it. It then reads the head as a simple span, which over-reads it, and the two errors leave the judge's head figure above the whole-frame figure on everything I built:

| Pavilion | Judge's head row (simple span, 0.33 m; `v/p1id.mjs`) | fe3d bolted (rigid) | Verdict |
|---|---|---|---|
| 6 m, lever 191734 | 0.49 | 0.42 (0.30) | accepted, right |
| 6 m, lever 193103 | 0.44 (E35-36, 0.222 m) | 0.37 (0.27) | accepted, right |
| 8 m | 1.27 | 0.93 (0.53) | refused by its roof lines, falsely (section 3) |
| 10 m | 2.80 | 1.53 (0.72) | refused, right |
| 12 m | 5.07 | 2.13 (0.91) | refused, right |

To look for a design that the stated limitation lets through, I built four pavilions whose parallel roof lines sit close to the head while the lines ending on it span 6 to 7 m (`v/calls/tr1.json` to `tr4.json`: box [7,6,3], [8,7,3] and [6,8,3], purlins at 0.4 to 0.5 m, `supports: low`). Three are accepted (0.9481, 0.9473, 0.8497), and fe3d reads them at 0.58, 0.62 and 0.77 with bolted crossings, with the head the worst member. The fourth is refused. The limitation would let a design through only where the head is stiff enough as a simple span at 0.33 m but not at its real width; with the simple span over-reading by about two at these sizes, the stated limitation and the over-read cancel each other, so neither is a reliable figure. The in-plane analysis in finding 1, with the head's width taken as half the span of the roof lines that end on it, would make the figure honest.

## 5. fs-judge31: other attacks (brief items 2b to 2d)

- **(b) Long flat roofs and heads the beam rows do not read.** fe3d on honest exports, against their verdicts: trunk 0.25, entrance 0.11, ent324 0.10, creased roof 0.06, box 0.07, vault 0.11, drum and cone 0.01, form-found 0.00, torus (`v/calls/torus.json`, accepted 0.9764) 0.1 mm at most, crease-topped box (`crease.json`, accepted 0.8561) 0.81 bolted and 0.13 rigid, barn extrusion (`barn.json`) 0.17 rigid, half-revolve (`rev180.json`) 0.01 rigid; the 12 m vault 0.88. No accepted design read over 1 except the Free recipe (finding 4).
- **(c) Edge and fold sides.** No honest design I built is refused by the new rule: torus, half-revolve with profile edges, barn, crease-topped box, roof, pavilions, recipes. Moving the seam off the fold to escape it is closed by geometry (the panel then leaves the surface or its corner leaves the rafter). Stub rings fall to the 0.02 m cover gap, and a ring of a thin custom section falls to the beam rows. The remaining route is finding 2.
- **(d) The cell floor's 1 mm margin.** It holds as stated (section 1, s19 #3). Changing the cage record to shrink the measured cell would move the surface away from the panels and frame, which the coverage and deviation rows read; I did not build that mutant.

## 6. fs-judge32 (brief item 4)

Every spelling s19 named is caught, and so are thirteen more of mine (finding 3 lists them); three binary or nested spellings pass. Honest previews: the cage pages of box, entrance, ent324, roof, trunk, crease, torus, the six pavilions and tr1 to tr4 (`v/pv3.mjs`) all read `failed: []`.

## 7. Product total against check-run (brief item 5)

Each export was made through the product over stdio and scored by `node judge/check-run.mjs --suite design --input <design.json>` (`v/cr.sh`, log `v/cr.log`), one at a time. `--profile all` prints the robotic-forming line last, so the four conventional designs were rerun with `--profile conventional-2026`, their own profile.

| Design (kind) | Profile | Product reply | check-run |
|---|---|---|---|
| Free recipe (patch) | robotic-forming | 0.9776 yes | 0.978 ACCEPT |
| Form-found four edges | robotic-forming | 0.9785 yes | 0.979 ACCEPT |
| Guide box (cage) | robotic-forming | 0.979 yes | 0.979 ACCEPT |
| Trunk with limb (cage, extruded faces) | robotic-forming | 0.9087 yes | 0.909 ACCEPT |
| Creased roof (cage, extrude and crease) | robotic-forming | 0.9742 yes | 0.974 ACCEPT |
| Crease-topped box (cage, crease) | robotic-forming | 0.8561 yes | 0.856 ACCEPT |
| Torus (cage) | robotic-forming | 0.9764 yes | 0.976 ACCEPT |
| Pavilion 12 m, `supports low` | robotic-forming | 0.7114 no | 0.711 BELOW |
| Lever 191734, `supports low` | robotic-forming | 0.9743 yes | 0.974 ACCEPT |
| Pavilion tr3, box [8,7,3] | robotic-forming | 0.8497 yes | 0.850 ACCEPT |
| Vault (extrude, arch) | conventional-2026 | 0.9996 yes | 1.000 ACCEPT |
| Barn (extrude, profile) | conventional-2026 | 0.9992 yes | 0.999 ACCEPT |
| Drum (revolve) | conventional-2026 | 0.9991 yes | 0.999 ACCEPT |
| Half drum (revolve, sweep 180) | conventional-2026 | 0.9979 yes | 0.998 ACCEPT |

All fourteen agree to check-run's three decimals.

## Judge gaps

- **Arch stretches** are read by span over depth plus a near-straight-part heuristic; neither is a mechanical reading, and the heuristic refuses smooth arches that stand on footings (finding 1).
- **Support restraint** (whether a footing takes thrust) is not read at all, and every arch row assumes it does.
- **Same-level crossings** hold nothing (the decided grillage reading); the judge over-reads cage roofs by 2.3 to 27 times against the whole bolted frame (section 3).
- **A fold under 30 degrees** is not a fold (finding 2).
- **Binary and nested strings** in the preview data are not decoded (finding 3).
- **Joint fixity** of grid shells is not stated or read (finding 4).

## What I could not verify, or did not do

- fe3d is a linear, small-deflection analysis without buckling, without a roof diaphragm and with panel load lumped at corners; its two joint models bracket the joint, not the footing. Its figures are an independent cross-check, not a design check.
- The proposed in-plane analysis and the fold threshold were not run on the fixtures, the sweep or the selftest (the brief excludes the selftest and the full product suite).
- The cell-floor mutant that shrinks the cage record itself (5d).
- A browser check of the cage preview.

## Side effects of this review

- **Files written:** this report, `.agent-work/review-s20/progress.md` and `.agent-work/review-s20/v/` (scripts, call lists, replies, workspaces, mutants).
- **Files read outside the worktree:** the pilot exports under `~/Worktrees/framespec-scratch/pilot/` and my s19 scripts under `~/Worktrees/framespec-scratch/review-s19-v/`, read only (copied into `v/` and repointed).
- **check-run's side effects:** check-run created `judge/.scratch/` and `.agent-work/judge-preview-fixture/` (both gitignored); I moved them to `.agent-work/review-s20/trash/side-effects/`. The review folder is 32 MB.
- **Processes and git:** every server and check-run I started has exited. No git command that changes anything was run, and nothing was deleted.
