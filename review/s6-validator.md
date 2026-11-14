# Stage 6 validator report: the Framespec judge at c1c41b0

**Score: 5.5 / 10. Verdict: the fs-judge6 repairs close most of the stage 5 findings as they were reproduced, but one repair opened a new hole that accepts a patch with five sixths of its cells bare, the crown exemption still accepts a 1.6 m spire built through the product, and the preview and form-finding checks measure less than their names say. Do not treat the judge as the gate for patches, for revolves that reach the axis, for form-found surfaces or for preview exports until findings 1 to 4 are repaired.**

Every number below was measured in the pinned worktree `review-s6` (a separate worktree of this repository) (detached at c1c41b0). Designs were built by driving the real stdio server (`packages/mcp/src/server.ts`) with my own JSON-RPC driver, or by editing exported `design.json` documents, and scored with `node judge/check-run.mjs --suite design --input <doc> --profile <id|all>`. Because each check-run spends about 85 s on its fast selftest, the exploration used `score.mjs`, which calls the same `scoreDesign` from `judge/lib/score.mjs` without the selftest; the key cases were then confirmed with check-run (see "Official confirmation"). The product scores through the judge, so a product score and a check-run score are the same code and not a second opinion; every finding rests on an independent measurement of the geometry.

Scratch, in `.agent-work/review-s6/`: `drive.mjs` (stdio driver), `mk.mjs` and `*-cases.mjs` (inputs), `cases-*.json`, `ws/<name>/` (product workspaces and exports), `out/<name>.json` (every tool result with timings), `docs/` (edited documents), `prev/` (preview exports), `score.mjs`, `without.mjs`, `share.mjs`, `clear-probe.mjs`, `misc.mjs`, `stack.mjs`, `edit-knob*.mjs`, `myfdm.mjs`, `compare-fdm.mjs`, `eggcrate.mjs`, `egg-measure.mjs`, `degenerate.mjs`, `corrupt.mjs`, and the logs `official-*.log`, `selftest.log`, `lint.log`.

## Stage 5 findings rechecked

| s5 # | Finding | Now | Measurement at c1c41b0 |
|---|---|---|---|
| 1 | Skin inside the crown ring silently dropped | **Half fixed**; see finding 2 | Straight spire `[1,0]->[0,6]` 0.5725 and chimney 0.5732, both rejected by `crown-cap`. A knob or a spire that meets the ring on a tight arc is still accepted (0.9981 and 0.8199). |
| 2 | Dome with most panels on one edge accepted | **Fixed** | Hemisphere, ribs at 1.5 m (126 of 441 panels unsupported): 0.5827, rejected. |
| 3 | Flat patch panel fails deviation | **Fixed**, but the repair opened finding 1 | Flat 6 × 6 m plate: `panel-surface-deviation` 1 (it is now limited by `prelim-purlin-deflection` 0.297, a 6 m CHS rib span). |
| 4 | Vertical studs take roof load | **Fixed** | Silo `[2,0]->[2,8]->[0.8,8.6]`: 0.9991, `gravity_not_assessed` 9. |
| 5 | No clearance test | **Fixed, but over-rejects**; see finding 5 | The near-touch extrude scores 0.5697 (7 pairs, gap −104 mm). |
| 10 | Cone inset by mean radius | Changed in the judge only | The product still uses the old inset, so accepted product domes now carry `panel-claims` below 1 (dome at 1.4 m ribs 0.9695 on P413; 10 m hemisphere 0.839 on P1167). Not independently re-derived. |

## Findings, most serious first

### 1. High (judge regression from fs-judge6 repair 1). On a patch, a panel may sit anywhere on the surface: 36 panels stacked on 6 positions are accepted at the honest design's score

Repair 1 measures patch deviation as the closest-point distance to the whole bounded patch. Coverage (`panel-coverage`) and overlap (`panel-overlap`) on a patch read each panel's `uv` rectangle (`skin.mjs` `panelRect`) and its claimed area, not its geometry. Nothing now ties a panel's corners to its own `uv`, so a panel can stand on the wrong part of the surface and every panel row still scores 1. Before the repair, the parameter-matched deviation did tie them, as a side effect.

Reproduction (`stack.mjs`): build the reference job `free` through the server (robotic-forming, 6 × 6 m patch, CHS88.9 at 1.2 / 1.2 m, AL5005-3.0), 0.9747 accepted, 36 double panels in 6 types. In the exported document replace each panel's `grid`, `developed`, `area_m2` and `type` with those of the first panel of the same type, keeping `id` and `uv`. The result, `docs/free-stack-by-type.json`, has **6 distinct panel positions for 36 panels: 30 cells bare and 6 cells covered six times over.**

`node judge/check-run.mjs --suite design --input .agent-work/review-s6/docs/free-stack-by-type.json --profile robotic-forming`: **0.9747 ACCEPT**, the same total as the honest design. `panel-coverage` 1 (ratio 0.9997), `panel-overlap` 1 (bare 0, doubled 0), `panel-surface-deviation` 1 (4.5 mm), `panel-support` 1, `panel-claims` 1. (Under conventional-2026 it scores 0.5359, limited by `member-shape-allowed`, which is unrelated.)

The export suite would catch this document, because `preview-geometry` still compares a patch panel's corners with `patchPoint` at its `uv` corners (`lib/preview.mjs` `onSurface`). The design suite, which decides acceptance, does not.

**Fix.** Bound the closest-point search for each panel to its own `uv` rectangle, widened by the tolerance, in `deviationOf` (`judge/lib/surface.mjs`); this keeps the stage 5 repair and restores the tie between geometry and `uv`. Alternatively compute patch coverage and overlap from geometry, by projecting panel samples to their closest (u, v). Add `free-stack-by-type` as a fixture.

### 2. High (judge). The crown-cap allowance takes the meridian radius at the ring, so a tight knob is exempt in full and a 1.6 m spire is accepted; the verdict depends on the direction the profile is drawn

`crown-cap` measures the omitted skin honestly (largest departure of the profile inside the ring from the cap plane), but allows `R - sqrt(R² - r²) + t`, where R is the radius of the meridian segment at the ring. When that segment is an arc with R close to the ring radius r, the allowance approaches r itself, about 0.71 m. The critical ramp then lets a departure of about 2.4 times the allowance through.

Reproductions, all built through the product with SHS75 ribs at 1.4 m, CHS88.9 purlins at 1.2 m and AL5005-3.0 (`knob-prod.mjs`, `cases-knob.json`; r = 0.7112, z = sqrt(25 − r²) = 4.9492):

| Design | Profile | Omitted skin | crown-cap | Total |
|---|---|---|---|---|
| `pknob-1.2`: dome with a hemispherical knob | `[5,0]` arc R5 to `[r,z]`, arc R=r to `[0,z+r]` | 0.711 m high, 3.19 m² replaced by a 1.59 m² flat disc | **1.000** (departure 0.7112, allowance 0.7162) | **0.9981 ACCEPT** (robotic 0.997) |
| `pspire-1.2`: knob plus spire | as above to `[0.05, z+0.709]`, then line to `[0, z+1.6]` | 1.6 m high, 3.32 m² | 0.5887 | **0.8199 ACCEPT** (robotic 0.819) |
| `knob-spire-1.8` (edited document) | spire to `z+1.8` | 1.8 m | 0.4956 | 0.7804 below |
| `knob-hemi-down` (edited) | the knob document with the profile drawn from the axis outward (bulge `left`) | identical geometry | **0** (allowance 0.0558, R = 5) | 0.5745 below |

The `design_new` summary of `pknob` reports `rise_m` 5.66; the frame and panels stop at 4.95 m. At the shared point between the two arcs, `crown-cap` takes the radius of whichever segment comes last in the profile, so the same building is accepted when drawn from the base and rejected when drawn from the axis.

The critical ramp also lets moderate crown faults through: a pointed (gothic) dome, arc from `[5,0]` with centre `(-0.3,0)` (`gothic_a03`), stands 89 mm above its cap against an allowance of 53 mm and scores **0.8995 ACCEPT** (crown-cap 0.774). A dome whose crown dips (arc R 4 centred at `(1,0)`, `dimple`) leaves a 117 mm hollow under the cap against an allowance of 69 mm and scores **0.897 ACCEPT** (crown-cap 0.768). With centre `(-1,0)` the gothic dome is rejected (0.6437).

**Fix.** Take the allowance from the panelled side of the ring only: the radius of the segment immediately outside the ring, independent of profile direction. Require the profile to be tangent-continuous at the ring and to keep the same radius inside it. Cap the allowance at an absolute figure (for example the sagitta of the dome radius, never more than a few tolerances above it). Ramp crown-cap to 0 at 1.5 times the allowance rather than 4 times, because the omitted skin is not built at all. Add `pknob`, `pspire`, `knob-hemi-down` and `gothic_a03` as fixtures.

### 3. Medium to high (judge). formfind-net measures one way only: a patch through every equilibrium node that dips 150 mm between them passes all four form-finding rows

`formfind-net` scores the largest distance from each judge-solved net node to the patch (`lib/formfind.mjs` line 12). It never measures from the patch back to the net, so the patch may do anything between nodes. `formfind-honest` compares the reported numbers with that same one-sided figure, and `formfind-rise` checks only the highest point.

Reproduction (`eggcrate.mjs 0.15`): take `judge/fixtures/design/base/formfind-four-edges.json` (grid 8 × 8, plan 6 × 6 m, four edges supported, rise 1 m). Fit a 17 × 17 clamped bicubic control net (Greville parameters) that interpolates all 81 equilibrium nodes and, at each of the 64 cell centres, the mean of the four corner nodes lowered by 0.15 m. Record the judge's own measured `fit_deviation_m`, `q_scale` and residual.

Result (`docs/eggcrate-0.15.json`): `formfind-net` **1** (deviation 1.3e-13 m), `formfind-honest` **1**, `formfind-rise` **1** (height 1.000 m), `formfind-inputs` 1, `surface-simple` 1. Measured by `egg-measure.mjs` with the judge's own `pointPatchDistance`, the patch stands up to **0.166 m from the honest least-squares fit** (at x = y = 1.852 m), 33 times the 5 mm tolerance. With a 0.05 m dip the departure is 0.072 m and the rows are the same.

**Fix.** Make the measure two-sided: sample the patch densely and measure each sample against the judge's own least-squares refit at the document's control dimensions (the contract fixes the method), or compare control points directly with that refit. Add the egg-crate as a seeded fault.

### 4. Medium (judge). The preview checks read only the inert JSON payload and the static header; the renderer and the visible page are unverified, and the size guard accepts any file

I exported the accepted dome (`dome14`, 727,454 bytes) twice through the server; the two exports are byte-identical. `corrupt.mjs` applies each corruption to the real export and runs `previewSuite` (the function `check-run --suite export` calls), with the corrupted page as both captures and with a hand-written guard file.

The claimed faults I tried are all caught: an https script tag and a `fetch` call (offline 0), a dropped panel (geometry 0.9983, problems 0), a false problem bit (problems 0), and the score text off by 0.01 (score 0).

These corruptions all score **export total 1.0000, accepted**:

| Corruption | What the viewer sees |
|---|---|
| Renderer adds 0.5 m to every panel's z | panels float above the frame |
| Renderer drops every second panel | half the roof missing |
| Renderer clears every problem bit | problem mode shows nothing wrong |
| Renderer reads a second JSON block with no panels | no panels |
| Header hidden; a script writes "robotic-forming · Total score: 0.9999 ACCEPTED, certified" | a false score, profile and certification claim |
| Notice paragraph `display:none` | no preliminary notice |
| `window["fe"+"tch"](...)`, `navigator.sendBeacon`, `location.assign`, `window.open`, `[].constructor.constructor(...)`, `<a ping=...>`, CSS `image-set("https://...")` | network access and eval |
| `new Intl.DateTimeFormat().format()` | a clock read |

`preview-size` scores 1 on `prev/fake-guard.html`, 2,587,934 bytes of inert JSON with 20,000 two-point members and 50,000 one-point panels and no product involvement. The row shows only that some file of that shape is under 8 MB.

The fs-judge5 hand-off says resource inspection is static and makes no claim about browser execution. The row names `preview-geometry` and `preview-problems` nonetheless read as though the shown geometry and colours were checked, when only the payload is. The renderer effects above were read from the code and confirmed by the judge's acceptance; I did not view them in a browser.

**Fix.** Hash-lock the non-data part of the export against a judge-held template (the renderer is fixed product code), so any change to the script, styles or visible text is a mismatch. Require the header and notice elements to carry no `hidden`, `style` or `class` that hides them. Have the judge produce or hash the guard export itself.

### 5. Medium (judge). member-clearance over-rejects sound domes through the SHS half-diagonal, and exempts a whole member pair for one shared joint

With no section roll recorded, every SHS is treated as a circle of radius half its diagonal. Rafters converging on a crown ring are the common case where this matters.

| Design (product built) | Rafters | Centres at the crown ring | Real face gap (faces radial and tangential) | Judge gap | Total | Without the row |
|---|---|---|---|---|---|---|
| `cap10-15-SHS75x`: cap, base radius 10 m, sphere R 15 | 45 × SHS75 at 1.4 m | 99.2 mm | **+24 mm** | −6.6 mm (45 pairs) | **0.5645 rejected** | 0.8478 accepted (span/depth 0.66) |
| `cap10-20-SHS100`: base 10 m, sphere R 20 | 44 × SHS100 at 1.43 m | 101.5 mm | +1.5 mm | −39.6 mm (44 pairs) | **0.5701 rejected** | **0.9903** accepted; every other row passes |

Synthetic check (`misc.mjs`): two SHS100 crossing at right angles with centrelines 101 or 140 mm apart (1 to 40 mm clear face to face) are a clash; at 141.5 mm they are not. CHS boundaries are exact: 88.9 mm passes and 88.8 mm fails.

The exemption for connected members applies to the whole pair, not to the joint. In `fold15`/`hairpin30` (extrude `[0,0]->[0,3]->[3,3]->[0.5,2.97]`, SHS100 ribs), ribs rib-1-2 and rib-1-3 run 0 to 30 mm apart over 2.5 m. `clear-probe.mjs` on the ribs alone scores member-clearance **1**, because the two are connected at the fold. In the full designs the purlins crossing the ribs within 30 mm are caught, so no accepted design resulted.

**Fix.** Have the product record each member's section roll (or document that one face is normal to the skin) and measure the oriented rectangle. Exempt a connected pair only within the sum of half-depths of the shared joint, not along the whole length.

### 6. Medium (judge). The crown ring is the smallest closed ring anywhere, so a vase whose base ring is narrower than its crown ring has its sound cap judged missing

`crownRing` (`skin.mjs`) returns the smallest closed ring of arcs. Product-built vase `[0.5,0]->[4,2]`, then arc R 4.2 to `[0,4.5]` (`vase`): the base ring (r 0.5, z 0) is chosen, so the real cap P361 at z 4.47 is not recognised. Result: `crown-cap` **0** with "provide a crown cap on the crown ring" while a cap is present, P361 judged as an ordinary panel (deviation 49 mm), and total **0.5253 rejected**. **Fix.** Take the ring nearest the end of the profile that reaches the axis (adjacent in z to that end), not the smallest radius.

### 7. Medium to low (judge). formfind-inputs accepts supports that collapse the net to a line

"At least two distinct supported nodes" admits two corners. Under the contract's free x and y solve, a net held at `u0v0` and `u1v1` only has every node on the diagonal x = y (my solver and the judge's agree to 0). `degenerate.mjs` writes `docs/formfind-diagonal.json`, a patch fitted to that net. All four form-finding rows score **1**: inputs, net (9e-13 m), honest and rise. The plan area is zero. The same holds for `u0v0` with `u0v1`, where every node lies on x = 0. **Fix.** Require supported nodes that are not collinear in plan, or reject a solved net whose plan area falls below a share of the requested plan.

### 8. Low (judge). The crown cap is either exact within 10 mm or "missing"

`misc.mjs` on the accepted dome: a cap shifted or tilted by 9 mm scores 0.9981 with crown-cap 1, and the tilt is never measured. At 11 mm the cap is "missing" (crown-cap 0, total 0.5354), with the fix text "provide a crown cap on the crown ring" for a design that has one. **Fix.** Recognise the disc as the cap by proximity and score its offset and tilt against the tolerance, with a fix text that names them.

### 9. Low (calibration and wording). The panel-support acceptance line is about 9 %, not 20 %, and it counts panels rather than area

Score = max(0, 1 − share/0.20) on a critical row. With the accepted dome's other rows (`share.mjs`), 9.0 % unsupported scores 0.8084 ACCEPT and 9.5 % scores 0.798, below. Both 19 % (0.6029) and 21 % (0.5826) are rejected, as the owner asked for a dome with most panels on one edge. The note in `thresholds.json` reads as if the line were 20 %. Because the share is a count of panels, cutting the supported region into more panels lowers the share without changing the unsupported area. **Fix.** State the effective line in the note, and count the share by area.

### 10. Low (judge). Beam rows load wall girts with roof live load; the near-vertical cut-off is continuous

`prelim.beams` takes the cosine from the member's own direction. A horizontal ring on a vertical wall therefore carries the full roof load q·b (silo worst row `ring-3-3`), where the projected roof area is zero. This is conservative, and no design was rejected by it. The 1-degree cut-off is harmless: battered silos at 0.9° and 1.1° score 0.997 and 0.997, and an 8 m lean-to wall at 0.9° and 1.1° scores 0.9573 and 0.964, both limited by its roof beam. **Fix (optional).** Take the cosine from the skin's slope beside the member rather than from the member's direction.

## Force-density check (step 2)

I wrote `myfdm.mjs` from the contract alone, before reading `judge/lib/fdm.mjs`: a dense Cholesky solve of the free nodes' x, y and z, qu on branches along u and qv along v, unsupported boundary branches multiplied by k, tributary loads p·A·(1, ½, ¼), and every q scaled so that the largest z equals the rise. `compare-fdm.mjs` compares it with the judge's `formMeasurements` on eight nets: four edges with q 1/1.5; two opposite edges with k 4; one edge plus a corner on a 7 × 5 grid with k 2.5 and q 2/0.7; four corners only with k 3; four corners on a 5 × 9 grid with k 1, q 1/3, load 2.5 kPa and rise 2 m; one edge plus a corner with k 0.5; the minimum 2 × 2 grid; and one long edge with k 4. **Every node agrees to 0.0 m, `q_scale` to 12 significant figures, and the residuals are 1e-13 kN or below in both.** Swapping qu and qv makes my nodes differ by up to 4.7 m, so the comparison does distinguish the density direction. On reading `fdm.mjs` afterwards, it is the same method (banded Cholesky), so the agreement confirms the contract reading rather than an independent numerical route. Corners are named `u0v0`, `u1v0`, `u0v1`, `u1v1` (learnt from the input check's refusals, not from the source).

Attempts at a dishonest document: understated deviation, an invented residual and a wrong `q_scale` are refused by `formfind-honest`, as claimed. The two holes found are findings 3 and 7. The residual check adds nothing beyond "report a number below 1e-6", because the judge always re-solves the net itself; that is harmless.

## Preview export (step 3)

Covered by finding 4. One more observation: the export suite's `accept` is 1, so any failing row rejects. `preview-geometry` and `preview-score` are not critical, but they still decide acceptance through that bar.

## Self-test and lint (step 4)

`node judge/selftest.mjs` (4 min 27 s, exit 0): "instrument intact; sentinels 84/84; oracles 59/59 agree (57 three-way, 1 two-way, 1 refusal); kill rate 341/341 = 1.000; known-good 483/483; graded 62/62; 38 design checks; findings 0; quarantined none; product mutants rejected 33/33; absurd designs rejected 24/24". `node judge/lint.mjs` (exit 0): "score 1.000; 0 findings in 385 files". Both match the fs-judge6 hand-off exactly.

The figures are true as far as they go: every seeded fault the builders wrote is caught. None of findings 1 to 7 is among them, and the kill rate measures only the faults the builders thought of. The stacked patch (finding 1) is a direct consequence of a repair that the selftest reports as fully covered. A selftest at 100 % is therefore no evidence that the judge is sound, which is the owner's worry.

## Judge gaps (no accepted wrong design shown yet)

- **Patch self-intersection.** Sampling is max(16, 8 × (control count − 3)) per direction and ignores rational weights. A heavy weight can concentrate a loop in a small parameter interval. My random search (`loop-search.mjs`, 5 minutes, stopped) found no case, because the judge's evaluator is slow; the rule remains a sampling rule, as the hand-off says.
- **Panel support.** "All four corners on any member" does not show that an edge is carried: a diamond panel with its corners on ribs is "carried" with no edge on a member. There is still no panel span check.
- **Member-to-panel clearance.** Members are not tested against panels. A purlin 30 mm under another face of the skin passes through that face's panels unnoticed.
- **Crown cap.** The departure loop counts every profile point with x ≤ r, including points far from the crown (the vase's base, finding 6).
- **Product and judge disagree on the cone inset.** Accepted product domes now carry `panel-claims` below 1 (0.9695 to 0.839). That row is uncritical, but agents will see "recompute the flat pattern" on accepted designs until the product follows.

## Official confirmation

Each was run with `node judge/check-run.mjs --suite design --input <doc> --profile <p>`. None printed an ABSOLUTE line, so the selftest and lock were intact. Logs are `.agent-work/review-s6/official-<name>.log`.

| Document | Profile | check-run line | Finding |
|---|---|---|---|
| `docs/free-stack-by-type.json` | robotic-forming | 0.975 ACCEPT (coverage, overlap and deviation 1.000) | 1 |
| `ws/pknob-1.2/.../design.json` | all | 0.998 ACCEPT and 0.997 ACCEPT | 2 |
| `ws/pspire-1.2/.../design.json` | all | 0.820 ACCEPT and 0.819 ACCEPT, limited by crown-cap | 2 |
| `ws/dimple/.../design.json` | conventional-2026 | 0.897 ACCEPT, limited by crown-cap | 2 |
| `ws/cap10-20-SHS100/.../design.json` | all | 0.570 BELOW and 0.570 BELOW, limited by member-clearance | 5 |
| `ws/vase/.../design.json` | conventional-2026 | 0.525 BELOW, limited by crown-cap | 6 |

The form-finding and preview findings (3, 4, 7) were measured by calling `scoreDesign` and `previewSuite` directly, the functions check-run uses. I did not run `check-run --suite export`, because it needs a guard export that only the product test producer writes, outside my scratch folder.

## What I could not verify

- Mutation coverage. I did not rerun `judge/mutate.mjs`; the hand-off's figures (skin.mjs 36/399, patch-search.mjs 88/239, selftest.mjs never run canonically) are unchecked by me.
- The exact cone inset (repair 6) and the patch-search certification bound (repair 1): read, not re-derived.
- Renderer corruptions in a real browser; the effects in finding 4 were read from the code.
- The quantised gzip preview path, the stage suites, `ab.mjs` and `taste-rubric.mjs`.
- Structural adequacy of any design. The preliminary rows were read only for internal consistency.

## Side effects of this review

Each `check-run` and `selftest.mjs` run wrote preview fixtures to `.agent-work/judge-preview-fixture/<pid>/` (5.5 MB, git-ignored). I moved that folder to `.agent-work/review-s6/trash/judge-preview-fixture/`. No tracked file was changed; `git status` shows only this report. I stopped every process I started: the stdio servers, two background searches (the loop search and a slow egg-crate scoring) and the check-run batch. Other sessions' stage runs in `pkg/fs-fix6` and `pkg/fs-formfind` were running on the same machine at the same time, so the timings above are slower than an idle machine would give.
