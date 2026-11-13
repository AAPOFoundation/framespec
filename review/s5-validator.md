# Stage 5 validator report: Framespec at 127a4d6

**Score: 5.5 / 10. Verdict: do not treat the judge as the gate for revolves with steep or tall crowns, for domes, or for any patch until findings 1 to 4 are repaired.**

Every script passes. `node judge/selftest.mjs` reports the instrument intact (sentinels 38/38, oracles 59/59, kill 222/222, known-good 381/381, absurd 22/22), `node judge/lint.mjs` reports 0 findings in 315 files, and all 301 product tests pass. My own measurements still found three classes of wrong design that both the product and the judge accept, two sound designs that both reject, and wording that contradicts the scorecard. Five of the seven findings from `review/final-validator.md` hold as fixed; one is only half fixed, and the dome-support finding is not fixed.

Product and judge cannot disagree, because the product scores through the judge (`packages/mcp/src/common.ts` imports `judge/lib/score.mjs`, and the preview's problem colours import `judge/lib/api.mjs`). Re-running `check-run` on an exported `design.json` repeats the same code, so it is not a second opinion. Every finding below was found by measuring geometry independently of both.

Method. All designs were built by driving the real stdio server (`packages/mcp/src/server.ts`) with my own JSON-RPC driver, then scored with `node judge/check-run.mjs --suite design --input <design.json> --profile all`. Scratch, drivers, case files and outputs are in `.agent-work/review-s5/`: `drive.mjs` (stdio driver), `run-design.mjs` and `batch.mjs` (new, frame, panels, score and export, then check-run), `cases*.json` (inputs), `out/<name>.json` (every tool result with timings), `batch-log.txt`, and the measuring scripts named under each finding. The brief was missing from the pinned worktree because `.agent-work/` is git-ignored. I read that one file from the main checkout's `.agent-work/pkg-fs-mvp/` and copied it to `.agent-work/review-s5/brief-S6-review-s5.md`; nothing else in the main checkout was read.

## Earlier findings rechecked (review/final-validator.md)

| # | Earlier finding | Now | My measurement |
|---|---|---|---|
| 1 | Drum wall measured as flat chords | **Fixed** | Drum `[2.5,0]->[2.5,2.2]->[0.6,3.2]`, SHS75 at 1.5 m, CHS88.9 at 1.2 m: 0.905 ACCEPT (limited by the crown ring's roll radius, which is correct). The same holds with a 1 mm batter (0.904), drawn top-down (0.905) and at a sweep of 180 degrees (0.903). |
| 2 | `design_new` invites "Design accepted" | **Fixed** | Every incomplete result carries `status` ("surface only; not yet scored as a building ...") and `stage_score`. |
| 3 | Accepted dome carries unsupported panels | **Not fixed**; see finding 2 | A hemisphere with 76 % of panels on one edge is accepted at 0.8065. |
| 4 | Crown ring breaks its own section rule | **Fixed** | Notes read "Crown radius 0.7112 m: section rule governs (sheet 0.3 m; section 0.7112 m)", which is 8 × 88.9 mm. |
| 5 | Overhangs read as folds | **Fixed** | Curl canopy that turns back 0.6 m under itself: 0.858 (roll-radius limited) and robotic 0.995. Hook lip 0.997. Revolved mushroom with an under-curled edge 0.999. A real crossing profile still gets 0.536. |
| 6 | `structure_note` wording | **Reworded, now wrong the other way**; see finding 6 | |
| 7 | Top-level preliminary flag, CSV notice row, duplicate patch supports, cantilever fix text | **Fixed** | `design_score` and `design_export` carry `preliminary: true`. CSVs carry the notice as a labelled column, with 0 `#` rows. A perimeter-supported patch has 24 supports, all unique. Patch deflection fixes mention `frame_set supports`. |

## Findings, most serious first

### 1. High (product and judge). Everything inside the crown ring is silently dropped, however much skin is there; tall spires, chimneys and horns are accepted

When a revolve reaches the axis, the product ends the frame and panels at a crown ring of radius max(sheet rule, ring-section rule), about 0.6 to 0.71 m, and closes it with a flat disc. It does this at the first point where the profile comes within that radius, whatever the profile does above that point. The judge then leaves out the skin inside the ring from coverage (`judge/lib/skin.mjs` `crownOf`, `areaWithin`; thresholds `crown_opening_max_radius_m: 1.0`) on the stated assumption that the cap "sits on the ring, below the surface by the sagitta of the opening". That assumption holds for a shallow dome and fails for any steep crown. Nothing measures the height or area of what is left out.

| Design (conventional-2026, inputs in `cases1.json`, `cases2.json`) | Surface asked for | Frame and panels built | Skin left out | Score |
|---|---|---|---|---|
| Spire: `{"kind":"revolve","profile":{"start":[1,0],"segments":[{"to":[0,6]}]}}`, SHS50 0.6 m / SHS50 1.0 m | 6.0 m high | 2.40 m high + flat cap | 6.88 of 19.11 m² (36 %) | **0.996 ACCEPT** |
| Chimney: `[5,0]->[0.5,2]->[0.5,12]->[0,12.2]`, SHS75 1.5 / CHS88.9 1.2 | 12.2 m | 1.91 m + cap | 33.1 of 117.3 m² (28 %) | **0.998 ACCEPT** |
| Spike: `[4,0]->[0.6,1]->[0,7]` | 7.0 m | 0.97 m + cap | 11.9 of 62.6 m² (19 %) | **0.998 ACCEPT** |
| Pit: `[4,0]->[0.6,2]->[0,-1]` (funnel below the cap) | z -1 to 2 | 0 to 1.93 m + cap | 6.3 m² | **0.998 ACCEPT** |
| Horn (agent's wrong bulge; see finding 9): `[5,0]->[0,5]`, r 5, `bulge: left` | 5.0 m | 2.43 m + cap | 4.05 m² | **0.862 ACCEPT** |

The `design_new` summary still reports `rise_m` 6, 12.2 or 7. The only trace in the notes is "Crown ring radius 0.7112 m; from sheet and ring-section rules." The preview shows a low cone under a flat cap at "Total score: 0.9979" (seen in the browser for the chimney), and problem mode lists "No listed problem" for every panel. Measured by `.agent-work/review-s5/omitted.mjs`: frame and panel z ranges from the exported `design.json`, and the omitted area by the judge's own `areaWithin`.

A hand-edited variant shows the same exemption: deleting the crown cap from an accepted dome (`dome-r14-nocap.json`, a 1.42 m hole in the roof) still scores 0.999 with `panel-coverage` 1.000.

**Fix.** In the product, refuse or warn when the skin inside the crown radius rises or falls by more than the cap's sagitta tolerance. Report the dropped height and area in `status` and in the notes, or let the agent end the profile at the ring. In the judge, check the cap against the surface (largest distance of the omitted skin from the cap plane, against the deviation tolerance) and require a cap whenever an opening is exempted. Add fixtures for the spire and the chimney.

### 2. High (judge). Domes with up to three quarters of their panels carried on one edge are accepted; the earlier dome finding is not fixed

Hemisphere `{"kind":"revolve","profile":{"start":[5,0],"segments":[{"to":[0,5],"radius_m":5,"bulge":"right"}]}}`, rib SHS75x75x4.0, purlin CHS88.9x4.0 at 1.2 m, sheet AL5005-3.0-1500x3000, varying only `rib_spacing_m` (`cases6.json`):

| rib_spacing_m | Panels | Lacking two carried edges | Share | Total |
|---:|---:|---:|---:|---|
| 1.4 | 415 | 0 | 0 | 0.998 ACCEPT |
| 1.5 | 442 | 126 | 29 % | 0.846 ACCEPT |
| 1.6 | 461 | 200 | 43 % | 0.834 ACCEPT |
| 1.8 | 469 | 288 | 62 % | 0.819 ACCEPT |
| 2.0 | 449 | 320 | 71 % | **0.810 ACCEPT** |
| 2.4 | 407 | 308 | 76 % | **0.8065 ACCEPT** |
| 3.0 | 342 | 286 | 84 % | 0.7995 below |

Cause. A panel with one carried edge scores 0.5 (`panel-support.mjs`). Because `blend` is 0.4 × mean + 0.6 × min, the check cannot fall below 0.5 unless some panel has no carried edge at all, so the critical factor stays at 0.8 or above, and a mean of about 0.99 clears the bar. Making panel-support critical (fs-judge4) therefore cannot reject this dome. `thresholds.json` `panel_critical_note` predicted rejection of the 577-panel dome only because its sliver row (0.4846) was the limit.

Product cause, measured by `.agent-work/review-s5/support.mjs`. With 21 ribs the base bay is 1.496 m, wider than the sheet's usable 1.46 m, so every panel in the three bottom courses is cut in half mid-bay with no member behind the seam (P1 to P126; one corner set on a rafter, the other free). The preview's problem mode marks exactly these 126 panels (checked panel by panel in the browser). The fix text sends the agent to purlins: "every seam needs a frame line behind it ... or purlin_spacing_m at the panel width". Purlins at 0.4 m do clear it (0.991), but with 420 members and 29.9 kg/m². The cheaper remedy, ribs at 1.4 m (184 members, 0.998), is never mentioned.

**Fix.** In the judge, score a one-edge panel well below 0.5, or score panel-support by the share of panels unsupported with a ramp that reaches 0 at about 20 %. In the product, choose the rib count so that the widest bay fits the usable sheet width, or put a rafter behind any mid-bay seam. Have the fix text name `rib_spacing_m` when the seams run along the ribs.

### 3. High (judge measurement). Flat panels on a patch are measured against the wrong point, so a perfectly flat plate fails surface deviation

`judge/lib/surface.mjs` `deviationOf` compares a patch panel with the surface "at matching parameters": the bilinear point of the panel at (s, t) against `patchPoint` at the same (u, v). That is a parameter mismatch, not a distance to the surface. Where the B-spline's parameter speed is uneven (always near clamped ends), a flat panel lying exactly in a flat surface is reported far off it.

Reproduction: robotic-forming, `{"kind":"patch","size_m":[6,6],"heights_m":[[0,0,0,0,0,0] x 6]}`, CHS88.9x4.0 at 1.2 / 1.2 m with perimeter supports, sheet AL5005-3.0-1500x3000. The summary says `curvature: "flat"`, `rise_m: 0`, and every panel corner has z = 0. Score: **0.554, limited by panel-surface-deviation 0.0114**, with "P21 stands 128 mm off the surface; tolerance is 5 mm: use narrower panels across the curve or a curved panel kind". P21's corners are `[0.41,-3,0] [1.38,-3,0] [1.38,-1.38,0] [0.41,-1.38,0]`, inside the plate. The preview's problem mode colours 34 of 35 panels "Over surface deviation limit" (seen in the browser). The same fault marks the flat end panels of my hidden-loop patch at 112 mm.

For `double` panels the product samples its grid at the very parameters the judge compares, so for them the check is a tautology and cannot fail. The deviation row therefore wrongly fails flat patch panels and measures nothing for double ones.

**Fix.** Measure patch deviation as the distance from each sample to the surface, by closest-point projection or a dense sampled mesh, as is already done for extrude and revolve.

### 4. Medium (judge). The preliminary beam checks ignore orientation: a vertical wall stud takes the full roof live load in bending

`prelim-purlin-deflection` and `prelim-purlin-bending` apply `w = roof load × tributary width` to every non-arch stretch, whatever its direction (`judge/lib/prelim.mjs` `beams`). A vertical stud is loaded as if it were a level purlin. Silo `[2,0]->[2,8]->[0.8,8.6]`, SHS75 at 1.5 m and CHS88.9 at 1.2 m, scores **0.731, limited by prelim-purlin-deflection 0.3667**: "rafter-1-1 deflects 161 mm against 32 mm (preliminary) over a span of 8.00 m". The figure is meaningless for a vertical member under gravity. The silo may need deeper studs for wind, but the reason given is wrong, and the converse holds as well: steep members are checked against a load they do not carry in that direction. **Fix.** Use the load component normal to the member, w·cos²θ for gravity per horizontal projection, or mark near-vertical stretches as not assessed.

### 5. Medium (judge). No clearance test: skins and members that nearly touch are accepted

Extrude `{"kind":"extrude","length_m":6,"profile":{"start":[0,0],"segments":[{"to":[0,3]},{"to":[3,3]},{"to":[3,1.5]},{"to":[0.02,1.5]}]}}` with SHS100 ribs at 3 m and SHS75 purlins at 1.2 m. The return ends 20 mm from the wall. Score **0.998 ACCEPT** (robotic 0.996). `.agent-work/review-s5/clash.mjs` finds 7 member pairs with centrelines 20 mm apart and no contact, for example rib-1-1 (SHS100) against rib-1-4 (SHS100), so about 80 mm of steel interpenetrates. `surface-simple` tests exact crossing only (`segSeg` distance below 1e-9), and `member-overlap` tests coincidence only. **Fix.** Add a clearance row: centreline distance at least the sum of half-depths for members not listed as connected, and skin-to-skin distance away from shared edges at least a stated gap.

### 6. Medium (product wording). The revolve `structure_note` contradicts the scorecard

On every revolve (dome, drum, cone, chimney, silo), `frame_set`, `panels_set` and `design_describe` say "No preliminary purlin figures apply; only preliminary span/depth is checked for ribs, rafters and rings." The scorecard applies `prelim-purlin-bending` and `prelim-purlin-deflection` to every one of them, and on the silo the limiting check is the deflection row. `prelim-span-depth` is n/a on the drum, cone and chimney, since no stretch rises 5 % above its chord. The note tells an agent that the check limiting its design does not exist. **Fix.** Derive the note from the rows that actually ran.

### 7. Medium to high (product). A unit mistake on a patch crashes the server; revolve framing time is quadratic; the member limit is checked only after building

- A patch entered in millimetres (`size_m: [6000,6000]`, heights up to 3000) is accepted by `design_new`. `frame_set` with CHS88.9 at 1.2 / 1.2 m then occupies the server for about 4 minutes 15 s and then **crashes the server: "FATAL ERROR: Ineffective mark-compacts near heap limit ... JavaScript heap out of memory", SIGABRT, no reply** (two runs: 251 s and 257 s; `crash.mjs`). The line guard `guard(nu + nv + 2)` in `framing/patch.ts` passes (about 10,000 lines), and the 20,000-member count is checked only after all the stock pieces are built (about 5 million). The transport handles one frame at a time, so even `ping` goes unanswered meanwhile. At 900 × 900 m the post-build check does refuse correctly (23,104 members, 733 ms).
- At sizes inside the documented limits, single calls take minutes. Vault 30 × 100 m at 0.6 m spacing (11,527 members, 10,688 panels): `frame_set` 150 s, `panels_set` 211 s, `design_score` 164 s. Revolves are worse. With SHS150 ribs and SHS75 rings at 0.6 / 0.6 m, `frame_set` takes 10.5 s on a 5 m hemisphere (742 members) and **156 s on a 10 m one (2,940 members)**, which is roughly quadratic. A 20 m hemisphere (about 11,800 members) had not returned after **24 min 56 s**, when I stopped it; the trend projects about 40 min, and over 2 h at the documented 20,000-member limit.
- `design_new` accepts a revolve or patch of any size (a 10 km dome from a profile in millimetres, area 157,079,633 m²), while an extrude is refused above a 60 m span. The legend shows `span_m: [0.5, 60]`, which the revolve and patch kinds do not enforce.

**Fix.** Estimate pieces (lines × ceil(length / stock)) before building. Apply the span and rise limits to every kind. Consider a work budget per call.

### 8. Low to medium (product). Patch panels are only flat or double, so a developable patch is reported as fully double-curved

`packages/core/src/modules/panels/patch.ts` emits `kind: 'double'` for any non-flat cell. A cylindrical vault drawn as a patch (4 × 4 control rows `[0,0] [2,4] [4,4] [6,0]` extruded along y; summary `curvature: "single"`) gets 64 double panels, `developable-share` 0 ("100 % of the skin needs double-curved forming"), and is rejected under conventional-2026 (0.539). The same uniform flat plate is cut into 14 distinct panel sizes (cells uniform in parameter, not in metres).

### 9. Low (teaching). Responses that do not teach the fix

- **Wrong bulge.** `bulge: "left"` from `[5,0]` to `[0,5]` draws a concave horn rising to a spike, not a dome. The summary (`curvature: double`, `rise_m: 5`) gives no hint, and finding 1 then hides the spike. Reporting concave or convex, or the profile's highest point after the crown cut, would teach the fix.
- **panels_set rebuilds the frame without saying so.** On the steep cone, `frame_set` reports 66 members; `panels_set` moves the crown ring from 0.5 to 0.6 m and the exported document has 55. The `panels_set` result carries only the new crown note, with no member count or mass.
- **Inapplicable supports are accepted silently.** `supports: "perimeter"` on an extrude is accepted (the hash changes) although the schema describes it as patch-only.
- **Guide wording.** The guide says "Replacing `name` requires `replace` and complete `spec`", but `replace: true` with a `surface` works and drops the frame and panels.
- **Refusals that do teach well** (`.agent-work/review-s5/out/mistakes*.json`): units out of range, unknown section with a nearby example, string numbers, missing fields, path escape, negative revolve radius, arc without bulge, radius below half chord, ragged heights, several designs without `design`. Each names the field and the allowed range or values.

### 10. Low (judge and product agree on an approximation). Cone cut widths near the crown are understated

`judge/lib/developed.mjs` and the product both inset a cone sector's angle by `2j / (a + b)`, using the mean radius. With the exact parallel inset of the radial edges, the crown-row panel P25 of the cone recipe closed at the axis (joint 0.01 m) measures 713.4 mm wide, against 709.0 mm claimed and accepted, an understatement of 4.4 mm. The error grows as b/a grows. Product and judge agree to 1e-15 because they share the formula. That shows agreement between the scripts is not evidence of correctness.

## Judge gaps (wrong measurement or no measurement; no accepted wrong design yet shown)

- `surface-simple` samples a patch at only 16 × 16. A 56-row control net with a small real loop, whose control polygon is simple (`hidden-loop-1-surface.json`, true crossings at u 0.4597/0.4963 and 0.4675/0.4778), scores `surface-simple` 1, with crossings 0 and net_crossings 0. That design still totals 0.46 to 0.49 because its tight loop fails roll radius, so no accepted wrong design resulted.
- Net folding is used as a proxy. In a random search over sound curves (clearance at least 0.3 m), 4 of 20 were scored 0 because the control net crosses, although the surface does not (`fpsearch.mjs`). The realistic case found (a 4 × 4 Bezier hump with crossed middle controls) also has a 0.094 m radius, so its rejection is partly earned.
- The crown exemption trusts any closed ring of 1 m radius or less (finding 1), and it accepts a missing cap.
- Critical rows with per-item half credit (panel-support), or with ramps to 4 × tolerance (panel-surface-deviation, member-on-skin), can sit at about 0.5, which still leaves a total of about 0.8.
- There is no check that the built frame and panels span the surface's stated height, span or area. A comparison of panel area with surface area would have caught finding 1 (85.8 of 117.3 m² on the chimney).
- There is no panel span check: a 3 mm sheet carried on two edges 3 m apart scores full support.

## Preview (step 3)

Served from `.agent-work/review-s5/ws` by a local server on 127.0.0.1:4471 and opened in the desktop app's built-in browser (Chromium WebGL).

| Design | Size | What I saw |
|---|---|---|
| vault | 63 KB | Renders; one type; frame lines visible only where panels are off. |
| dome-right | 728 KB (the size that failed for the orchestrator) | **Opened.** Type mode with 19 types plus legend. Problem mode marks 126 red bottom-course panels, matching the scorecard (126) and my independent support census panel by panel (P1 to P126). Dark scheme plus phone width (375 px): no horizontal scroll (scrollWidth 375), canvas 375 × 390, legend wraps, colours legible. |
| hidden-loop (robotic) | — | Problem mode marks 20 deviation panels, exactly my list (P1 to P10, P141 to P150); these are the false deviations of finding 3. |
| flat-plate-patch | — | 34 of 35 panels marked "Over surface deviation limit" on a flat plate (finding 3). |
| chimney | — | Low cone with flat cap, "Total score: 0.9979"; no sign of the missing shaft (finding 1). |
| near-touch | — | Renders; the 20 mm slot cannot be seen. |
| big-vault | 7.15 MB (just under the 7.5 MB JSON quantisation switch and the 8 MB guard) | Opens and renders 11,527 members and 10,688 panels. Orbit by drag works; the + button zooms (5 clicks); the wheel zooms; panels off shows the frame alone. At phone width in dark scheme it renders with no horizontal scroll. |

Observations:
- The build yields to `requestAnimationFrame` every 500 panels. While the browser pane was hidden, the 7 MB preview stayed at "Preparing panels: 500 / 10688" for over 45 s and finished only once frames were drawn. A preview opened in a background tab, or in a hidden pane, does not load until shown. This most likely explains the orchestrator's failure to open the 727 KB dome; the file itself is sound.
- Keyboard zoom: the handler accepts only `e.key === '+'`, so an unshifted "=" press does nothing. Shift+= sent by the automation tool also did not zoom, although the button and wheel did. I cannot tell whether that was the tool or the page.
- The header shows "Total score: 0.xxxx" with no bar and no accepted or below status. A 0.5647 design reads as well as a 0.9995 one unless the reader knows the bar.
- Problem mode covers only support, sliver and deviation. Designs limited by members, structure or coverage show "No listed problem" on every panel. The legend label is accurate but easy to read as "nothing wrong".

Not seen: the quantised gzip path (no design of mine crossed 7.5 MB of JSON; the 20 m dome that would have crossed it never finished `frame_set`), real touch pinch (pointer emulation only), Firefox and Safari.

## Honesty of wording (step 5)

Good: every score block carries `scope: "fabrication only; not a strength check"`; edit results and exports carry `preliminary: true` and the notice; incomplete designs carry `status` and `stage_score`; exports of unfinished designs say `accepted: "no"`; the preview footer carries the notice; no certification wording was found anywhere.

Faults: finding 6 (`structure_note`); finding 1 (`rise_m` and "accepted" for a building whose top was not built); the preview header (score with no bar); `panels_set` not reporting the frame change (finding 9); and the developable-share fix text claiming double curvature on a developable patch (finding 8).

## What I could not verify

- The quantised (gzip-base64) preview path, real-device touch, and browsers other than Chromium.
- A preview larger than the 7.15 MB vault: the 20 m dome never got past `frame_set` (finding 7).
- DXF contents in CAD, stage suites, `ab.mjs`, `taste-rubric`.
- Structural adequacy of any design. The preliminary rows were read only for internal consistency.

## Side effects of this review

Running the product tests wrote `fs-ab-s4/`, `fs-core/`, `fs-guide/`, `fs-view/`, `s3/` and `trash/` under `.agent-work/` (git-ignored). I moved them to `.agent-work/review-s5/trash/test-run-side-effects/`. `git status` is clean, and no tracked file was changed.
