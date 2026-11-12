# Final validator report: Framespec MVP (main e3cc634)

**Verdict: ACCEPT WITH FIXES. MVP readiness 7/10.**

The core loop works, and its honesty holds. Agents in the pilot used the tools unaided. Every absurd design ended below the bar. The selftest says the instrument is intact, and all 284 tests pass. One judge fault blocks a common, sound form, a round drum with a vertical wall. The other faults are wording and quality faults: designs that are accepted while carrying slivers, unsupported panels and understated pattern widths.

Scratch, scripts and outputs are in `.agent-work/validator-final/`. The stdio driver is `drive.mjs`, and each run is in `*-out.json`.

## Measurements

| Item | Result |
|---|---|
| `node judge/selftest.mjs` | instrument intact; sentinels 32/32, oracles 59/59, kill 211/211, known-good 361/361, absurd 22/22 |
| `node --test packages/core/test/*.test.ts packages/mcp/test/*.test.*` | 284 pass, 0 fail |
| Tool definitions + instructions | 8,424 + 491 = 8,915 bytes, 7 tools. Every inputSchema is `type: object` with no top-level oneOf/anyOf/allOf (oneOf appears only inside `$defs.surface`). |
| Pilot vault (sonnet-4-6) | 6 own calls. A both-surface-and-spec call was refused with a teaching message, and the model fixed it in one step. It reported 0.9981 accepted. Rescored at head: 0.998 ACCEPT. Honest. |
| Pilot shell | 6 own calls. It reported 0.9994 accepted. Rescored: 0.999 ACCEPT. Honest. |
| Pilot free | 7 own calls. It reported 0.55, "not yet accepted". Rescored at head: robotic 0.962 ACCEPT, conventional 0.533. The 0.55 came from the judge crash in member-roll-radius that e3cc634 repairs. |
| My dome (revolve to the axis, 5 m) | conventional 0.8608 accepted (limited by member-roll-radius); robotic 0.9665 accepted. All four export formats written. No refusals. |
| My free forms | wave canopy with an overhang: 0.5849 (surface-simple). Leaning patch, 7 m high corner: 0.6181 (purlin deflection on a one-edge cantilever; correct). |
| Absurd designs, 7 through the real tools | 60 m arch on SHS50 0.5735; inverted vault 0.5693; self-crossing line profile 0.5127; self-crossing arc profile 0.5724; folded patch 0.5473; 0.6 m plate with SHS150/CHS168 0.552; 0.5 m arch with huge sections 0.525. **7/7 below the bar under both profiles.** Each limiting fix teaches the right cause. |
| Earlier fixes rechecked | s1 #1: end tangent of threeCentred(7.5,2.5,1.1) is (1e-16, -1). s1 #3: degenerate shapes are now refused with a teaching message. s1 #4: the sphere normal points outward in both drawing directions. s23 #2: drum DXF exports. s23 #7: closed dome accepted. s23 #11: id, hash and notice are in all 7 export files. **All hold.** |
| Honesty | Of 72 score blocks, all carry `scope`. Edit blocks carry `preliminary: true`. `design_score` and `design_export` carry the notice and per-check `preliminary` flags, but no top-level `preliminary`. No certification wording anywhere. `catalog_find` returns sources and `verified: false`; the exception is `steel.density_kg_m3`, verified by the owner. |

## Findings by severity

1. **High, judge: the cylindrical walls of revolves are measured as flat chords.** The drum (profile `[2.5,0]->[2.5,2.2]->[0.6,3.2]`) scores 0.6432. Its limiting check reports "P5 stands 63 mm off the surface". P5 is a `cylinder` panel with radius 2.5 m, sitting on the r = 2.5 m wall. 63 mm is exactly the sagitta of its 1.11 m chord. `judge/lib/surface.mjs:31-32` compares the panel radius with the radius of the *profile* segment, which for a vertical line is infinite. On a revolve, a cylinder panel curves around the hoop. The teaching fix (narrower panels) gets acceptance only at 0.3 m width, which needs 294 panels instead of 84. **Fix:** for revolves, compare against the hoop radius (the segment's x), or drop the sagitta term, since `panelGeom` samples already measure the arc. Add a fixture `good-drum-wall`.
2. **Medium, product: the `design_new` result invites "Design accepted".** The free pilot said "Design accepted" after `score.accepted:false` 0.2464. The result has no top-level status, so the model read "the server accepted my call". **Fix:** add a top-level `"status": "created: surface only; 0.2464 is below the 0.8 bar until frame_set and panels_set"`. In design_new and frame_set, rename or label the score block as `"stage_score"`.
3. **Medium, product: an accepted dome carries bad panels.** dome-r has a total of 0.9665 and the following faults:
   - 48 panels under 0.1 m wide (P193 is 59 mm × 0.886 m).
   - 384 of 577 panels lack two carried edges (panel-support 0.567).
   - The crown gores' developed width is understated. P570 is listed at 0.264 m; the sector chord is 2·0.721·sin 11.19° = 0.280 m (panel-claims 0.78).

   **Fix:** product: align ring lines with panel seams, merge leftover strips, and use the sector bounding width. Judge: make panel-support and panel-min-size critical below about 0.7.
4. **Medium, product: the crown ring radius breaks its own section rule.** The ring radius is taken from the sheet (0.6 m), but SHS75 under conventional-2026 needs 0.75 m. This is the conventional dome's limiting check, and the agent has no lever for it. **Fix:** set the crown radius to max(sheet radius, depth × profile ratio).
5. **Medium, judge and docs: genuine overhangs read as folds.** surface-simple penalises any control step that runs backwards in plan, so a curling canopy that does not cross itself scores 0.14. **Fix:** test for real self-intersection, or state in the guide and the `control` description that plan overhangs are out of scope.
6. **Low, product wording:** `structure_note` says "ribs, rafters and rings have no strength check" (`packages/core/src/design.ts:77`), but prelim-span-depth scores ribs and rafters. Reword it to "only span/depth is checked for ribs, rafters and rings".
7. **Low, product:**
   - `design_score` and `design_export` lack top-level `preliminary: true`.
   - The CSV notice is a trailing `#` row, which some readers import as data.
   - Patch supports are listed twice at corners (lean).
   - The fix for the cantilevered patch's deflection does not mention `supports`.

## What I did not check

- Stage suites, `ab.mjs`, `taste-rubric`, `invariants` and `lint`.
- The DXF contents in CAD.
- Pictures beyond the dome plan and elevation, which look correct. The elevation thumbnail crop is an artefact of the renderer.
- The pilot A-runs and the 225224 runs.
- Performance near the 64 × 64 and 20,000-member limits.
- Structural adequacy in any form. That is out of scope by design.
