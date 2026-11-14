# Stage 7 validator report: Framespec at 97e0e13

**Score: 6.0 / 10. Verdict: the fs-judge7 and fs-fix6 repairs close the stage 6 false acceptances that I re-measured (stacked patch panels, the between-node dip, knob and spire crowns, half-diagonal clearance, the vase crown ring in the judge, collinear form-finding supports in the judge). No wrong design was accepted in this review. The new crown rule, however, rejects ordinary shallow domes: its "circular crown" test demands the meridian centre on the axis to 1e-9 m, so a 5 m hemisphere whose ring joint is typed to 3 decimals, or a dome whose radius is rounded to 1 mm, scores 0 on crown-cap while the product builds it without complaint. The product also refuses sound vases and hourglasses, cannot export a form-found design that has any problem panel, accepts collinear form-finding supports without a word, and takes 50 to 130 s for calls that are inside its size limits.**

Every number below was measured in the pinned worktree `review-s7` at 97e0e13. Designs were built by driving the real stdio server (`packages/mcp/src/server.ts`) with my own JSON-RPC driver, or by editing exported `design.json` documents. Exploration used `.agent-work/review-s7/score.mjs`, which calls the same `scoreDesign` that check-run calls but skips the selftest; the key cases were confirmed with `node judge/check-run.mjs` (see "Official confirmation"). The product scores through the judge, so a product score is not a second opinion; each finding rests on an independent measurement of geometry (arc centres, member positions, same-parameter patch distances) or on the product's own replies.

Scratch, all in `.agent-work/review-s7/`: `drive.mjs` (stdio driver), `mk1.mjs` and `mk2.mjs` (case generators), `cases1.json`, `cases2.json`, `ws/<name>/` (workspaces and exports), `out/<name>.json` (every reply with wall time), `out/batch1.log`, `out/batch2.log`, `out/official-*.log`, `docs/` (edited documents), `score.mjs`, `centre.mjs`, `stack.mjs`, `cyl.mjs`, `knob.mjs`, `egg.mjs`, `egg2.mjs`, `egg-measure.mjs`.

## Stage 6 findings rechecked

| s6 # | Finding | Now | My measurement at 97e0e13 |
|---|---|---|---|
| 1 | Patch panels stacked on six positions accepted | **Fixed** | `stack.mjs` on the product-built `free` (now 40 panels, 7 types): 0.5082 below; `panel-coverage` and `panel-overlap` 0 with `uv_geometry_mismatch`, deviation 7.28 m. |
| 2 | Crown allowance from the meridian radius; knob and spire accepted; verdict depends on drawing direction | **Fixed**, but see finding 1 | Product refuses the knob both ways (`pknob`, `pknob-down`) and gothic and dimple domes. Judge, with the hemisphere's frame and panels under a knob profile (`knob.mjs`): crown-cap 0 drawn up and drawn down (0.5744 both); hemisphere drawn from the axis 0.9978, the same as drawn from the base. |
| 3 | formfind-net one-sided; a dip between nodes passes | **Fixed** | `egg2.mjs`: a smooth dip dip·sin²(8πu)·sin²(8πv) on the judge's own reference, refitted at 33 × 33 controls, keeps every node (node fit 0.000 mm). Two-way deviation: 3.98, 5.97, 11.94 and 149.25 mm for dips of 4, 6, 12 and 150 mm; my same-parameter maxima 4.00, 6.00, 12.00 and 150.00 mm. |
| 4 | Preview checks static only | **Partly fixed** | Not re-run. The hand-off's account (10 of 14 caught, four renderer corruptions remaining) is consistent with the code read; I did not test it. |
| 5 | Clearance over-rejects through the SHS half-diagonal; whole-pair joint exemption | **Fixed** | Oriented widths and a joint sphere of radius ra + rb + tol (`member-clearance.mjs`). Product-built cap, base 10 m, sphere R 15, SHS75 rafters: member-clearance 1. `hairpin` and `near-touch` still rejected by member-clearance (0.5689, 0.5697), correctly. One new rejection is real, see finding 6. |
| 6 | Vase crown ring chosen as the smallest ring | **Fixed in the judge, moved into the product** | `crownRing` now sorts by meridian distance from the axis end. The product now refuses the same vase at `frame_set`, see finding 2. |
| 7 | formfind-inputs accepts collinear supports | **Fixed in the judge only** | Supports `u0v0`+`u1v1` and edge `u0` alone: formfind-inputs 0. The product accepts both at `design_new`, see finding 4. |
| 8 | Cap exact within 10 mm or "missing" | Not changed (not claimed) | `crownCap` still uses `near` at node_tol 0.01. |
| 9 | panel-support line about 9 %, counted by panels | Not changed (not claimed) | Note now says "20% or more scores 0", which is true; the effective acceptance line is still lower. |

## Findings, most serious first

### 1. High (judge). crown-cap treats a spherical crown as non-circular unless its centre lies on the axis to 1e-9 m, so realistic shallow domes are rejected while the product builds them

`checks/design/crown-cap.mjs` grants the sagitta allowance only when `circular` holds, and `circular` requires `Math.abs(q.c[0]) < 1e-9` and equal radii and centres to 1e-9. The arc centre is derived from the typed endpoints and radius, so any rounding in an agent's numbers moves it off the axis by far more than 1e-9 m. The allowance then drops to the 5 mm tolerance and crown-cap, a critical row, scores 0. The product's own rule (`packages/core/src/modules/framing/crown-report.ts` `reportCrown`) takes the radius of whichever segment holds the ring and never checks the centre, so `frame_set` builds the dome, and the agent then receives "retain the requested crown surface instead of covering it with a flat cap", which no tool parameter can do.

Arc centres measured by `centre.mjs` from the judge's own `profileSegments`:

| Design | Profile | Centre x | crown-cap evidence | Total |
|---|---|---|---|---|
| `agent-dome-9083` (product built) | `[5,0]` arc R 9.083 to `[0,1.5]` (R rounded to 1 mm) | 1.0e-4 m | departure 27.9 mm, allowance 5 mm, slope 4.5°, `flat_crown` false | **0.574 below** (check-run) |
| `agent-dome-725` (product built) | `[5,0]` arc R 7.25 to `[0,2]` (exact) | ~0 | allowed | 0.9963 accepted |
| `docs/knob-hemi-rounded-3dp.json` | the accepted 5 m hemisphere, profile split at the ring with the joint z typed as 4.949 | ~2e-4 m | departure 50.8 mm, allowance 5 mm, slope 8.2° | **0.5744 below** (the unsplit profile scores 0.9978) |
| `crown-r280` (product built) | base 2.5, R 2.8, top z to 6 decimals | 1.1e-8 m | departure 91.8 mm, allowance 5 mm, slope 14.7° | 0.5739 below |
| `cap10-20-shs100` (product built) | base 10, R 20, top z to 6 decimals | 1.3e-7 m | departure 12.6 mm, allowance 5 mm, slope 2.0° | 0.7747 below |
| `cap10-15-shs75` (product built) | base 10, R 15 | | departure 16.9 mm, slope 2.7° | 0.6511 below |
| `dome-short-arc` (product built) | R 5 to `[0.8, z]`, then an axis-centred arc R 20 to the axis | 1.0e-5 m | departure 12.6 mm, allowance 5 mm | 0.562 below (also finding 6) |

Every sphere cap whose rise is irrational for its radius (nearly all of them) needs rounded input, so in practice the sagitta allowance is reached only by Pythagorean triples and hemispheres typed exactly. The fs-fix6 and fs-judge7 validation tables use only exact hemispheres (R 5 to `[0,5]`) and so never met this.

**Fix.** Treat the omitted interval as circular when every omitted segment is an arc whose centre lies within the surface tolerance of the axis (or within, say, 1e-4 × R) and whose radii and centres agree to the same tolerance. Better, drop the shape test and allow the measured departure against R − sqrt(R² − r²) + t computed from the omitted arc's own radius, since departure is already measured analytically. Make the product use the identical predicate (one shared function), so that `frame_set` refuses exactly what crown-cap rejects. Add `agent-dome-9083` and `knob-hemi-rounded-3dp` as known-good fixtures.

### 2. High (product). The crown refusal counts skin anywhere on the profile within the ring radius, so sound vases and hourglasses are refused with a departure of several metres

`reportCrown` calls `inside(segments, c.radius_m)`, which keeps every part of the profile with radius at most the ring radius, wherever it is along the meridian. The judge fixed this in stage 6 (meridian station); the product still has the stage 6 fault.

| Design | Profile | Product reply at `frame_set` |
|---|---|---|
| `vase` | `[0.5,0]` → `[4,2]`, arc R 4.2 to `[0,4.5]` | "crown skin departs 4.466400 m; allowance 0.065653 m" (the base, 4.47 m below the crown, is counted) |
| `hourglass` | `[3,0]` → `[0.5,1]` → `[0.5,4]` → `[3,5]`, arc R 5 to `[0,6]` | "crown skin departs 5.033641 m; allowance 0.055839 m" (the neck at r 0.5 is counted) |

Both crowns are true spherical caps on a 4.2 m and a 5 m radius whose sagitta at the ring is within the allowance. The refusal's remedies ("End the profile at the ring, lower the crown, or use a pointed cap section") do not apply. **Fix.** Restrict `inside` to the meridian interval between the crown ring's station and the nearest axis endpoint, as `crown-cap.mjs` does. Add `vase` and `hourglass` as product regressions.

### 3. Medium to high (product). A form-found design with any problem panel cannot be exported; the refusal tells the agent to run design_score, which does not help

`packages/core/src/modules/export/problems.ts` `problemPanels` re-runs `panel-surface-deviation`, `panel-support` and `panel-min-size` on subsets of the panels with `runCheck(check, { ...doc, panels })`. It passes the raw document, whose surface kind is `formfind`; `scoreDesign` converts it to a patch first, but this path does not, so the check cannot read the surface and the export throws "design_export.format: panel-surface-deviation could not identify panels; run design_score". Reproduced on `ff-corners-k1`, `ff-edge-corner` (one panel 5 mm over the tolerance) and `ff-one-edge`, each straight after a successful `design_score`. Form-found designs with no problem panel (`ff-four`, `ff-corners`) export. An agent therefore cannot show the user a below-bar form-found design or its problem colours, and is sent in a loop. **Fix.** Apply the same formfind-to-patch conversion as `scoreDesign` before `runCheck` (or export the judge's conversion and reuse it); add a below-bar formfind export test.

### 4. Medium (product, judge wording, contract). Collinear form-finding supports are accepted by design_new, reported as a 6 × 6 m plan, and rejected only later with a fix addressed to the product

`design_new` with supports `corners: ["u0v0","u1v1"]` (`ff-diag`) or `edges: ["u0"]` (`ff-one-edge`) solves the net and returns a design. The summary reports `plan_size_m: [6,6]` while the bounds are a diagonal line (area 1.02 m² for a 36 m² plan) or a single line (`span_m` 0, x from 0 to 0, area 3.23 m²). Nothing in the reply says the net collapsed; the agent then spends `frame_set`, `panels_set` and `design_score` (0.3723 and 0.4397). The judge's fix text reads "refuse inputs outside the form-finding contract; use positive dimensions, loads and densities and noncollinear supported nodes", which is addressed to the product. `docs/DESIGN-DOC.md` (formfind inputs) still states only "at least two distinct supported nodes", so the contract and the judge disagree. A design with no supports at all is refused at once with a good message, so the check exists, only without collinearity. **Fix.** Refuse collinear supported nodes in `design_new` with a teaching message ("all supported nodes lie on one line in plan; support a second edge or a corner off that line"), state the rule in DESIGN-DOC, and report the solved plan bounds rather than the requested plan size.

### 5. Medium (product). Calls inside the size limits still take 50 to 130 s, and the work-budget refusal arrives only after the expensive call

| Case (all within documented limits) | Slow call |
|---|---|
| `ff-grid61` (grid 61 × 61, the maximum) | `design_new` 80.4 s, `frame_set` 52.2 s |
| `ff-big-plan` (plan 60 × 60 m, rise 10 m) | `frame_set` 131.3 s, then `panels_set` refused: "surface work budget 250000 weighted samples exceeded; increase panel bounds, reduce control rows, or reduce the surface" |
| `ff-rise-absurd` (plan 6 × 6 m, rise 30 m) | `frame_set` no reply within 120 s (stopped) |
| `ff-four`, `ff-cables` (the two guide recipes) | `panels_set` 11.1 s and 12.6 s, above the stdio session test's 10 s call budget |
| `ff-grid61x2` | `panels_set` 41.9 s |

The fs-fix6 hand-off's "size limits for every kind before building" does not yet answer quickly for form-found surfaces: the panel budget is checked after framing has run for two minutes, and the refusal names "control rows", which an agent cannot set for a formfind surface (the lever is `grid` or plan size). Out-of-range inputs are refused fast and well: plan in millimetres ("coordinates are metres, not millimetres"), rise 0.01 and −1, q 0, grid 62 and 8.5 all answer in under 50 ms. The huge load (`load_kpa` 1e6) is refused under `surface.q_ratio`, a misleading argument name, since densities scale with load. **Fix.** Estimate panel and framing work from grid, plan and rise in `design_new` and refuse before solving; name `grid` and plan size in the formfind budget refusal; aim the guide recipes under the 10 s budget.

### 6. Medium (product). Rafters converge on the crown ring in more numbers than the ring can hold; the clearance fix text does not say what to change

`exact-cap12-20` (base 12 m, sphere R 20 exact, SHS100 ribs at 1.43 m, CHS88.9 purlins at 1.2 m): 53 rafters reach the 0.7112 m crown ring. Adjacent rafter ends sit 6.79° apart, a centre chord of 2 × 0.7112 × sin 3.40° = 84.3 mm, so 100 mm SHS faces overlap by about 15.7 mm; 53 × 100 mm exceeds the ring's 4.47 m circumference. The judge reports `rafter-1-1-s2`/`rafter-2-1-s2`, minimum gap −15.8 mm, and rejects at 0.5674. The rejection is correct; the product should not build this. The fix text ("separate members outside their shared joint by their oriented outside section dimensions") names no parameter. In `dome-short-arc`, rings `ring-7-1` and `ring-8-1` are generated 0.04 mm apart in clash at the joint between two arcs. **Fix.** Stop alternate rafters at an intermediate ring when their ends would be closer than the section width at the crown, and have the clearance fix text name rib spacing, rib section or the crown ring when the clashing members are rafters at the crown.

### 7. Medium (calibration and honesty). Just under 15° a flat cap up to 95 to 120 mm below the asked crown is accepted at full marks; just over 15° the product refuses and the refusal does not mention the slope rule

Exact profiles (Pythagorean triples, so finding 1 does not interfere):

| Design | Sphere R | Slope asin(r/R) | Product | Judge |
|---|---|---|---|---|
| `exact-r275` (base 1.65, rise 0.55) | 2.75 | 14.99° | builds | **0.9946 accepted**, crown-cap 1; asked height 0.55 m, built 0.456 m, skin left out 1.62 of 9.50 m² (17 %) |
| `exact-r270` (base 1.62, rise 0.54) | 2.70 | 15.27° | refused: "crown skin departs 0.095351 m; allowance 0.005000 m" | not buildable |

At the largest ring (r 0.914, CHS114.3 purlins) the allowance below 15° is about 120 mm. The placeholder is the owner's to set, and the notes report "Asked-for height ... built height ... skin left out" honestly. Three wording problems remain. The refusal states "allowance 0.005000 m" without saying that the sagitta allowance was withheld because the slope exceeds 15°, nor that a smaller purlin section (smaller ring) is the cheapest remedy (`crown-r270-shs50` builds). The 300-byte cap in `refuse` (`packages/mcp/src/validate.ts`) cuts every crown refusal mid-number: "Asked-for height 6.000000 m; built height 5" for a built height of 5.0x m, and "built height 1" for 1.513 m, which read as whole metres. `docs/DESIGN-DOC.md` line 130 still says a cap is refused when skin departs "beyond the profile surface tolerance", the pre-fs-fix6 rule (the fs-fix6 hand-off notes this). **Fix.** Name the slope test and its threshold in the refusal and add "or a smaller purlin_section"; put the measured heights before the remedy text or shorten them so they are never cut; update DESIGN-DOC; have crown-cap evidence appear in the design_score row even when it scores 1, so an accepted 17 % omission is visible.

### 8. Low (product and judge agree, wording). Every closed revolve carries panel-claims below 1 on its crown cap

On every product-built closed dome the cap's developed size is 1.4224 m square while its corners measure 1.4124 m (for example P47 in `exact-r275`, P227 in `agent-dome-9083`), so accepted designs show "recompute the flat pattern from the geometry". A 1.4124 m square cannot hold the 0.7112 m radius disc it is meant to be cut to. **Fix.** Put the cap corners on the square that circumscribes the disc, or record the blank separately from the corners.

## New rules attacked and found sound

- **Patch cylinder panels** (`cyl.mjs` on the product-built `vault-patch-conv`, 40 cylinder panels, 0.9966 under robotic-forming): missing `arc_mid` 57 mm (flat chord) with the fix "record arc_mid ..."; missing `arc_mid` with radius × 3 the same; radius × 2 with a correct `arc_mid` rejected (disagreement reported as 6399 mm); `arc_mid` mirrored 115 mm; `arc_mid` and radius consistently changed to R 20, 47 mm; `arc_mid` slid along the chord, 254 mm; swapped uv, coverage and overlap 0. All rejected, each at 0.5733 or below.
- **Own-place patch deviation**: corners are pinned to their own uv corners and samples are confined to the uv rectangle, and coverage requires the corner match, so a uv rectangle that disagrees with its corners is rejected by three rows.
- **formfind-net two-way**: finding 3 of stage 6 above. A dip within 4 mm passes, as the tolerance intends. My first construction, an interpolating 17 × 17 net with alternate samples lowered (`egg.mjs`), rang to 404 mm near the corners (my measurement agrees with the judge's 404.62 mm), so it tested nothing subtle; the smooth dip in `egg2.mjs` is the valid test.
- **Coarse and fine grids, edge cables**: grid 2 × 2 (0.9787), 3 × 3 (0.9506), 61 × 61 (0.976), edge q ratio 1000 (0.9669) are accepted with formfind-net 1; corners-only and edge-plus-corner shells are rejected by member-clearance and panel rows, not by the form-fit rows. `ff-grid61x2` is rejected by panel-bend-radius at 0.14 m, which the solved net's 0.13 m minimum radius supports.
- **Terminal-ring detection**: an axis-centred R 20 arc joined to an R 5 arc (`dome-short-arc`) is read on the correct ring; the remaining fault there is finding 1.

## Judge gaps (no accepted wrong design shown)

- **Coverage census exempts every station with profile radius below the crown opening**, not only those between the ring and the axis (`skin.mjs` `census`, `profileAt(...)[0] < opening`). Bare skin on a narrow neck elsewhere on the profile would not count as bare. The product refuses such profiles at present (finding 2), so I could not build a case; once finding 2 is fixed this needs the same meridian-station limit.
- **Two-way sampling**: finite (at least 32 subdivisions and eight per span), as the hand-off states. A narrow rational-weight feature between samples was not attempted.
- **Section roll is a product convention**: SHS faces are assumed normal to the skin; the document carries no roll, so a rotated SHS cannot be declared or detected.

## Official confirmation

Run with `node judge/check-run.mjs --suite design --input <doc> --profile conventional-2026`; logs in `.agent-work/review-s7/out/official-*.log`. No ABSOLUTE line was printed.

| Document | check-run line | Finding |
|---|---|---|
| `ws/agent-dome-9083/.../design.json` | 0.574 < bar 0.800 BELOW (mean 0.957 × factor 0.60, limited by crown-cap) | 1 |
| `docs/knob-hemi-rounded-3dp.json` | 0.574 < bar 0.800 BELOW (mean 0.957 × factor 0.60, limited by crown-cap) | 1 |
| `ws/exact-r275/.../design.json` | 0.995 >= bar 0.800 ACCEPT (crown-cap 1.000) | 7 |

Each check-run took 174 to 240 s on the shared machine, including its fast selftest.

## What I could not verify

- The full `node judge/selftest.mjs` (about 13 minutes), lint and the stage suites; I did not run them on the shared machine.
- Preview renderer corruptions and the export suite; the four known static-reader gaps stand as reported.
- Mutation coverage of the new judge files; the hand-off's shard figures (for example 27/32 in `formfind-fit.mjs`, 18/32 in `formfind.mjs`) are unchecked.
- The judge's own scoring on a vase or hourglass document, since the product refuses to build one.
- Structural adequacy of any design.

## Side effects of this review

Only `review/s7-validator.md` and files under `.agent-work/review-s7/` were written. Each stdio server was stopped after its case; the `ff-rise-absurd` server was killed after its 120 s timeout. One background dip-scoring run was stopped by me and rerun in a lighter form. check-run wrote preview fixtures to `.agent-work/judge-preview-fixture/` (4.1 MB, git-ignored), which I moved to `.agent-work/review-s7/trash/judge-preview-fixture/`. `git status` shows only this report. Another session's stage run (`--suite stage --package fs-ab`) was running at the same time, so timings are slower than an idle machine would give.
