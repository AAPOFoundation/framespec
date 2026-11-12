# Stage 2 and 3 validator report: fs-frame, fs-panel, fs-export, fs-mcp

**Verdict: ACCEPT WITH FIXES, 6 / 10.**

The geometry the product emits is correct wherever I could measure it: on the four reference jobs and twelve designs of my own, every member end lies on the surface to 1e-9 m or better, every purlin and ring end meets a rib or rafter, the panels tile the surface with no gap cell and no overlap cell, every flat pattern unrolls its 3D piece to within 2.2e-6 m, the schedules equal the document, the tool's score equals the judge's score of the exported document on all 22 rows, the bytes are identical across runs and nothing was written outside the workspace. The score stops at 6 because the judge accepts plainly unbuildable buildings made through the tools with no hand editing (a 60 m arch of 50 x 50 x 3 SHS in one 60.4 m piece scores 0.972), because two of the four reference jobs end below the bar while the stage suite reports 0.979, and because of four fabrication defects in the product that no script sees: a DXF export that fails on any revolve with a vertical wall, panel types that merge two roll radii, cone patterns cut without the joint, and bay counts that change through floating-point division.

Reviewed at main `596ca95`. Every scratch script is in `.agent-work/validator-s23/` and runs as `node .agent-work/validator-s23/<file>` from the repository root; the server was driven over stdio by `client.mjs`, and no `mcp__*` tool was called. Nothing in the product, `judge/` or `data/` was edited, the lock was verified (`intact`, seal `6a70dc8e…`) and not rewritten, and nothing was recorded to the ratchet. The stage suites were rerun in a scratch copy (`repo-copy/`) so that test artefacts stayed out of the repository.

## Reproduction of the builder's figures

| Check | Result |
|---|---|
| `check-run --suite stage --package fs-mcp` | 0.979, ACCEPT (matches the builder's 0.979); taste 0.913, lint 0.967 |
| `--package fs-frame`, `fs-panel`, `fs-export` | 0.984, 0.981, 0.989, all ACCEPT |
| `node --test packages/core/test/*.test.ts packages/mcp/test/*.test.ts` | the two known failures only (shell panels, collapsed patches in framing) |
| Four reference jobs through the real server (`t1-jobs.mjs`) | vault 0.9993 ACCEPT, cone 0.9990 ACCEPT, **shell 0.7024 BELOW, free 0.5581 BELOW** |

## Findings, by severity

### 1. High, judge (and product wording): unbuildable designs made through the tools are accepted

Each row is the output of `design_new`, `frame_set`, `panels_set`, `design_score` with in-range arguments (`t11-absurd.mjs`, log in `absurd-log.json`).

| Design | What it is | Total | Result |
|---|---|---|---|
| `span60` | 60 m span, 3 m rise arch; ribs SHS50x50x3.0 at 6 m centres, each one piece of 60.40 m | 0.9723 | ACCEPT |
| `span40` | 40 m span, 4 m rise; the same 50 mm ribs, one piece of 41.06 m | 0.9725 | ACCEPT |
| `bigcone` | cone 56 m across; rafters SHS50x50x3.0, 26.17 m long, at 12 m spacing | 0.9446 | ACCEPT |
| `slab` | flat roof 12 m x 6 m at z = 3 m on 12 m SHS50 beams; supports at z = 3 m, no columns | 0.9989 | ACCEPT |
| `trough` | the vault job turned upside down, hanging 2.4 m below its supports | 0.9993 | ACCEPT (same total as the vault) |
| `eight` | extrusion of a self-crossing figure-of-eight profile | 0.9965 | ACCEPT |
| `fold` | free-form patch whose middle rows reverse, so the skin passes through itself | 0.9051 | ACCEPT under robotic-forming |
| `tiny` | 0.5 m square plate carrying CHS168.3 at 0.3 m centres, 307 kg/m2 | 0.9726 | ACCEPT |

- Cause: the two preliminary checks read only members whose `role` is `purlin` and whose shape is not `arc` (`judge/checks/design/prelim-purlin-*.mjs:9`), so ribs, rafters and rings carry no structural row; revolve jobs have 20 applicable checks and no structural one. `member-stock-length` is not critical, so a 60 m one-piece member costs 0.026. Nothing reads the ground, the direction of gravity or self-intersection.
- Product share: every edit result carries `"accepted": true` beside the total. The notice travels with `design_score` and the exports, and an agent that relays `accepted: true, total 0.97` for the 60 m arch has been handed a misleading word. Rename it (`meets_bar`) or add a sentence to the summary that acceptance is a fabrication score and says nothing about strength.
- Fix: judge gaps 1 to 8 below. In the product, `frame_set` should split a rib piece at the stock length as it already splits at 120 degrees (`framing/geometry.ts:39`).

### 2. High, product: `design_export` format `dxf` fails on any revolve with a vertical wall

- Evidence: `drum` (profile `[2.5,0] -> [2.5,2.2] -> [0.6,3.2]`, a round pavilion with a conical roof) scores 0.8994 ACCEPT, exports json, schedule and svg, and returns for dxf `design_export.arguments: unable to build or read this design; use design_new with a valid surface and catalog_find for allowed names` (`own-log.json`, step 7).
- Cause: `export/dxf.ts:12` destructures `panel.sector`, and a cone piece whose two rings have equal radius has no sector (`panels/geometry.ts:37`, `ruled.ts:65`); 39 of the 65 drum panels are of this kind.
- Fix: in `pattern()`, draw a rectangle when `panel.sector` is absent; better, emit such pieces as `kind: 'cylinder'` with `radius_m`. Add an export test on a revolve with a vertical segment.

### 3. High, product: a panel type can hold two roll radii, and the schedule states one

- Evidence (`t14-types.mjs`, design `tworadii`: arcs of radius 4 m and 6 m, purlins at 1.25 m): type `T1` has 20 panels, 12 on the 4 m arc and 8 on the 6 m arc. `types.csv` and `design_describe list: types` both give `T1, count 20, radius 4`. A shop rolling to the schedule forms 8 panels to the wrong radius.
- Cause: the type key is kind and developed size only (`panels/module.ts:27-28`); `schedule.ts:19,37` and `mcp/src/schedules.ts` print the first panel's radius. The judge's `panel-unique-types` uses the same key, so both agree on the wrong grouping.
- Fix: add `Math.round(radius_m * 1000)` for cylinders and the rounded sector radii and angle for cones to the key.
- The same design holds a panel of 29 mm x 1.49 m (`T2`, four of them), the sliver between a purlin line and the joint of two arcs; neither product nor judge has a minimum panel width.

### 4. Medium, product: cone patterns in the DXF ignore `joint_m`

- Evidence (`t4-dxf.mjs`, cone job, measured from the DXF vertices): outer edge 1178.1 mm, inner edge 392.7 mm, straight edge 2499.9 mm, area 1,963,414 mm2. These are the nominal sector (3.75 m x 18 degrees = 1178.1 mm; area 1,963,495 mm2), so sixteen panels cut from this file close the ring with no joint. In the same export set `panels.csv` gives 1.1633 x 2.5054 m, which is the nominal box less the 10 mm joint, and the cylinder and flat patterns in other DXF files are drawn less the joint (vault: 1175.6 x 1490.0 mm against nominal 1185.6 x 1500.0).
- A second inconsistency: the sector is drawn from angle 0 and not about its bisector, so its extents in the file (2561.2 x 1158.8 mm) are not the scheduled box (2505.4 x 1163.3 mm).
- Cause: `export/dxf.ts:12-18` draws `panel.sector` unchanged.
- Fix: inset the sector by half the joint on all four edges (radii by `joint/2`, angle by `joint / mean radius`) and rotate it by half its angle.

### 5. Medium, product (S3): the tool definitions do not say what the coordinates mean

- Evidence (`tools-list.json`): the seven definitions are 7,308 bytes with one property description in all the schemas (`offset`). Nothing states that a profile point is `[x, z]`, that on a revolve x is the radius about the vertical axis, which side `bulge: left` is, how `control` rows and `heights_m` rows map to x and y, that the spacings are maxima, or which way ribs run on a patch.
- Consequence observed: writing a dome from the descriptions alone I tried `bulge: 'left'` and `'right'`; both were accepted, with areas 53.70 and 62.83 m2, and only the second is the sphere cap. An arc with no `bulge` is accepted without a word (`t6-robust.mjs`, "arc without bulge").
- Budget: definitions plus instructions are 7,636 of 9,000 bytes, which leaves 1,364 bytes for six short descriptions.
- Description sentences that are untrue or incomplete: `frame_set` "with spacings in metres" (they are upper limits; 0.7 m on 4.2 m gives 0.6 m, finding 8; on a revolve `rib_spacing_m` is measured at the largest ring); `panels_set` "pattern_m" (the first panel only, whatever the number of types); `catalog_find` offers family `I`, for which the catalogue holds no row and the answer is an empty list. The rest are true, including every sentence of `packages/mcp/README.md` that I could exercise.

### 6. Medium, product: panel edges at profile joints and eaves have no member under them

- Shell job: `panel-support` 0.6333, 32 of 96 panels with one carried edge. The judge is right here. Purlin lines are placed at even arc length and ignore segment joints (`framing/swept.ts:22`), while panels are cut at every joint (`ruled.ts:43`), so the strips beside each haunch joint (0.735 m and 0.349 m wide) have a long edge on no purlin. With the known P89 mismeasure repaired the shell job reaches 0.9833 (`t13-csv.mjs`), so this finding alone does not reject it.
- Design `eave` (wall 2.3 m, arc roof): purlins on the wall at z = 0 and 1.195 m and none at the eave. Design `drum`: the nearest ring is 27 mm below the eave kink.
- Fix: add every interior profile joint to the purlin lines. The judge's fix text for this row offers `set align:"frame"`, an argument no tool has (gap 15).

### 7. Medium, product: a roof closed at the crown cannot be accepted, and its crown node is not listed

- `hemi` (4 m garden dome), `dome-r` and `apex` (cone to a point) score 0.708, 0.703 and 0.678, limited by `panel-bend-radius`: "P111 curves to 0.00 m … flatten the curve or choose a thinner sheet". The apex gores do reach zero radius, and neither offered fix helps; the only route is an open crown, which the refusal does not mention.
- All rafters meet at the apex point with no ring and no connection: on `dome-r` 17 rafters give 136 touching pairs that `connections` omits (`analyse.mjs`, "missing": 136; every other design lists exactly the touching pairs, for example vault 52 of 52, sector 136 of 136).
- Fix: stop rafters and panels at a crown ring of at least the sheet's minimum radius and schedule a cap, or list one crown connection naming every rafter; reword the fix.

### 8. Medium, product: bay counts change through floating-point division

- Evidence (`t9-align.mjs`): length 4.2 m with `rib_spacing_m: 0.7` gives 7 bays at 0.6 m where 6 at 0.7 m were asked for (`4.2 / 0.7 = 6.000000000000001`, then `Math.ceil`). The panel module then recomputes the count from the adjusted spacing and gets 8 strips, so seven panel joints sit on no rib. The judge's `panel-support` stays at 1 because the long edges still lie on purlins.
- Rate: 40,906 of 2,000,000 random length and spacing pairs, and 7,006 of 235,528 pairs with one decimal place, change count on the round trip `ceil(L / (L / d))`.
- Where: `framing/swept.ts:8,14`, `framing/patch.ts:24`, `panels/ruled.ts:31,34`, `panels/patch.ts:9-10`.
- Fix: `Math.ceil(x - 1e-9)` in framing, and pass the bay counts to the panel module in place of the spacings.

### 9. Medium, product: one catch-all refusal covers three different faults and offers the wrong fix

`…arguments: unable to build or read this design; use design_new with a valid surface and catalog_find for allowed names` (`mcp/src/validate.ts:71`) was returned for the DXF fault of finding 2, for an SVG above 400,000 bytes (74,400 panels), and for `frame_set` on a triangular patch that `design_new` had accepted. In each case rebuilding the design is the wrong advice. `panels_set` on the same patch answers `panels_set.curvature.normal: singular surface point`, naming an argument that tool does not have. Pass the module's own message through for `export.*` and `structure.*` prefixes as is done for `surface`, `framing`, `panels` and `curve`.

### 10. Medium, product: in-range inputs make the server unresponsive

`t10-heavy.mjs`: a 20 m span vault 120 m long with ribs at 0.6 m, purlins at 0.4 m and 0.2 m panels (13,002 members, 74,400 panels) takes 118 s for `panels_set` and 142 s for `design_export json`, because every call rebuilds and rescores the document; 200 m at 0.3 m and 0.3 m gave no answer in 60 s; a 300 x 300 control net (3.7 MB, under the frame limit) gave no answer to `design_new` in 120 s. Calls queue behind the running one. The only guard is 100,000 panels (`panels/divide.ts:4`). Add a member-count guard with a teaching refusal, a cap on the control net, and a score cache keyed by `spec_hash`.

### 11. Low to medium, product: exports other than `design.json` carry no design id or hash

`t15-misc.mjs`: after `design_export dxf` and `schedule`, a `panels_set` edit and `design_export json`, the folder `exports/latest/` held `panels.csv` with 42 panels and `patterns.dxf` from hash `f4922ce1…` beside `design.json` with 84 panels and hash `cbd737db…`. No CSV, DXF or SVG file names the hash. Write the hash into the comment lines and the SVG title, and remove or mark the other formats in the folder when the hash changes.

### 12. Low to medium, product: the model has no thickness, and nothing says so

Members and panels share the design surface (member ends are 0 m from it), so a 100 mm rib is centred on the skin and a purlin is scheduled node to node: the vault purlins are 3.000 m between ribs that are 100 mm wide. On a patch every perimeter member end is a support whatever its height (canopy: 32 supports between z = 2.00 and 2.88 m; the `free` job: z = 0 to 0.75 m), so a canopy on columns with an overhang cannot be expressed. State "centreline lengths, connections unresolved" in the `members.csv` comment lines until `fs-connections`, and give a patch frame a rule for which ends are supports.

### 13. Low, product

- `structure` module: `api.purlin` is called by nothing in `design.ts` or `packages/mcp` (grep). The structural figures an agent sees come from the judge's two checks only, and the module's own note never reaches a result.
- A free path is a polyline of `2n + 1` points (13 on the `free` job). Its scheduled length is 0.02 to 0.11 % short of the true curve (free: 90.736 against 90.777 m in total) and its chords stand 6 to 11 mm off the surface; the path appears in no export except `design.json`.
- `next` is wrong twice: `design_new` from a spec that already has a frame and panels answers `frame_set`, and `panels_set` on a design with no frame answers `design_export`.
- Refusal wording: an invalid design name is told to "use a simple lowercase name such as latest"; a patch below 4 x 4 is told "use 4 to more entries"; a string or `null` for a number is "number outside the allowed range".
- `catalog_find kind: limits` prints `"SHS": 10` for `roll.min_radius_per_depth.SHS`, a numeric key with no unit, in eight rows.
- `frame_set` on a revolve returns `ribs: 0, purlins: 0` beside `roles: { rafter, ring }`.
- A linked `state.json` in one design folder makes every call on every other design fail with `…workspace: linked or special path refused`, and the refusal does not name the path. A wrong `--workspace` exits 2 with nothing on stderr.
- The DXF carries the notice as `999` comments only, which a CAD program discards on import.

## What held under measurement

| Item | Method | Result |
|---|---|---|
| Member ends on the surface | judge's `profileSegments` and `patchPoint`, my own nearest-point search (`analyse.mjs`) | 16 designs, worst 6.3e-10 m (patch), 1.8e-15 m (ruled) |
| Arc members along their length | 96 samples per member against the surface | within 0.22 mm (sampling of my reference) |
| Purlin and ring ends meet a rib or rafter | distance to the densely sampled primary | worst 0.22 mm (same sampling); 0 on patches |
| Connection list | every touching pair of members against `connections` | exact on 13 designs; 136, 120 and 45 pairs missing at the closed crowns of `dome-r`, `apex` and `hemi` (finding 7) |
| Panel gaps and overlaps | cell census in (arc length, y), (arc length, angle) or (u, v): each cell counted for 0, 1 or more panels | 0 gap cells and 0 overlap cells on all 16 designs |
| Shared edges of double-curved panels | neighbours' boundary grid points | 0 m mismatch on 60, 87 and 67 pairs |
| Panel area against surface | exact for ruled; 200 x 200 quadrature for patches | ratio 1.000000 on cylinders, cones and flats; 0.9979 to 1.0003 on patches and on cone strips over an arc |
| Flat patterns | independent triangle-strip unrolling of each 3D piece, six corner-to-corner distances against the pattern | worst 2.2e-6 m over more than 1,000 cylinder, cone and flat panels on 12 designs |
| Cone sector on my own case | cone 3 m to apex, rise 2 m: 360 x 3 / sqrt(13) / 16 = 18.7211 degrees | document 18.721132 degrees |
| DXF measured from coordinates | vault T1 rectangle 1175.6 x 1490.0 mm, area 1,751,644 mm2 | equals developed size; cone see finding 4 |
| Schedule CSV | rows, length, mass and area sums against the document and my integration | equal to 1e-6 on six designs; splines 0.02 to 0.04 % short |
| Preliminary figures by hand | vault purlin SHS75x75x4.0, 3 m, 1.1856 m spacing: w 0.4739 kN/m, 2.83 mm, 22.7 MPa; bench purlin 0.9 m: 0.03 mm, 1.9 MPa (own polygon section properties) | judge 2.8 mm, 22.7 MPa; 0.0 mm, 1.9 MPa |
| Preliminary label | every result and export read | `preliminary: true` on every edit result, list page and section row; notice on `design_score`, `design_describe`, `design_export`, every CSV, DXF and SVG; `loads.preliminary` in the document |
| Free-path members flagged | `free`, `canopy`, `weighted` | 14 of 14, 16 of 16, 15 of 15 carry `approval: engineer`; listed in `members.csv`; a non-catalogue section is refused by `frame_set` and by `design_new spec` |
| `catalog_find` | all four kinds | 9 sections, 3 sheets, 2 profiles `verified: false`; limits 24 false and 1 true (steel density, as briefed) |
| Tool score against the judge | 11 designs, both profiles, every row, drivers | 0 disagreements (`t8-agree.mjs`) |
| Profile difference | one canopy under both profiles | 0.7756 against 0.4798; rows that differ are `member-shape-allowed` 1 / 0 and `panel-class-allowed` 1 / 0 with the stated reasons, plus the three weight overrides in the profile file |
| Determinism | same 36 calls in two workspaces and twice in one | stdout SHA-256 identical (44,174 bytes); 33 files identical |
| Confinement | `../`, absolute, upper case, 41 characters in names, `out` and `design`; `designs`, a design folder and `exports/latest` as symlinks; hard-linked and symlinked `state.json` | all refused; outside folders empty; repository outside my scratch unchanged |
| Protocol | bad JSON, batch array, missing `jsonrpc`, object id, notification edit, `params` array, `__proto__`, `NaN`, 4.2 MB frame | correct error each time; 104 stdout lines all JSON; 0 bytes on stderr; a notification created no design |
| Result sizes | every call made | largest seen 4,663 bytes (`design_describe panels`, limit 40); each reference job is 5 calls and 6.1 to 7.1 kB in total |
| Spec round trip | exported `spec` into `design_new` for five designs | same hash and total each time |

## What the pictures showed

Rendered with `qlmanage` from the exported SVG (padded to a square first, because Quick Look crops), then viewed.

- Vault and shell: the rib arcs follow the profile; purlins meet ribs at every crossing in plan; panel outlines (drawn as chords between corners) touch the rib arc at each purlin line; the mid-bay panel joints show as lines between ribs. On the shell plan the extra panel line beside each springing, which lies on no purlin, is finding 6.
- Cone: 16 rafters, rings at both ends, 16 panels between rafters, nothing crossing.
- Free and canopy: a 7 x 7 and 7 x 9 grid of free paths, panels inside the grid, no gaps; the paths are visibly polygonal in elevation (finding 13). One panel row on the canopy is split mid-cell where the cell exceeded the sheet.
- Dome: rafters converge on one point at the crown with no ring; panel strips sit between rings where the sag tolerance cut them, which is where `panel-support` loses credit.
- Drum: the ring nearest the eave sits just below the kink; the wall panels draw correctly although the DXF fails.
- `span60` draws as a single shallow line 60 m long, and `fold` looks like an ordinary shell in both views, so neither default view reveals a folded surface.
- Nothing is inside-out, because nothing is offset from the surface (finding 12).

PNG files, all in `/Users/george/Content Factory/prototypes/framespec/.agent-work/validator-s23/png/`, each as `<name>-plan.svg.png` and `<name>-elevation.svg.png`: `vault`, `shell`, `cone`, `free`, `canopy`, `bench`, `dome`, `dome-r`, `apex`, `drum`, `gable`, `sector`, `hemi`, `span60`, `fold`, `tworadii` (32 files).

## Judge gaps

New gaps only; the fifteen of stage 1 and the P89 tangent-joint mismeasure are left out. "m" numbers are hand-edited copies of the vault or free document scored with `check-run --suite design` (`t12-mutants.mjs`, files in `mut/`); the vault reference is 0.9993.

| # | Gap | Evidence | Closed by |
|---|---|---|---|
| 1 | No structural row for ribs, rafters or rings; revolve designs have none at all | `span60` 0.9723, `bigcone` 0.9446 | A preliminary span-to-depth or slenderness row on every primary member; fixtures `bad-60m-shs50-arch`, `bad-26m-shs50-rafter`, a graded 12 m case |
| 2 | Stock length is not critical and bottoms out | a 60.4 m one-piece member costs 0.026 of the total | Make `member-stock-length` critical, or a fixture expecting a total below the bar at 3 x stock |
| 3 | Structural rows are selected by the label `purlin` | m4: 12 m SHS50 purlins 0.5483; the same members with role `rail` 0.9989 | Select by geometry (any member carried by two others); fixture `bad-role-renamed` |
| 4 | Structural rows skip `shape: arc` | m6: the same purlins declared as arcs of 1e9 m radius, 0.9967 | Treat an arc by its chord span; fixture `bad-near-straight-arc` |
| 5 | Declared loads are trusted | m5: `roof_live_kpa: 0`, `cladding_dead_kpa: 0`, spacing 0.001 m: bending passes on the 12 m SHS50 purlins | Take loads from `limits.json` and measure the spacing between purlin lines; fixture `bad-zero-declared-load` |
| 6 | A support can be any point | m2: all ribs deleted, each purlin end called a support, 1.0000; m11: one support for the vault, 0.9993; `slab` supports at z = 3 m | Supports at the lowest level of the frame, one per primary foot; fixtures `bad-no-ribs`, `bad-one-support`, `bad-floating-supports` |
| 7 | No sense of ground or gravity | `trough` 0.9993 | A row comparing support height with the frame's lowest point; fixture `bad-inverted-vault` |
| 8 | Members off the surface, through each other or doubled | m3: two crossing floor diagonals, a tie and an 11.9 m mast, 0.9976; m7: every member twice, 0.9901 | A member-on-surface row and a pairwise clash row; fixtures `bad-diagonal-through-space`, `bad-twin-members` |
| 9 | Self-crossing or folded surfaces | `eight` 0.9965, `fold` 0.9051 | Profile self-intersection test; patch normal reversal across the net; fixtures of both |
| 10 | Overlap that offsets a gap (listed in the plan as a validator item, with no fixture) | m1b: half the roof bare and the other half double, 0.9993 | The cell census of `analyse.mjs` as a check; fixture `bad-half-skin-doubled` |
| 11 | `connections` is never read | m9 emptied and m9b pointing at members that do not exist, 99 m away: 0.9993; 136 unlisted pairs at a crown | Well-formedness at weight above 0 (members exist, `at` on both, every touching pair listed); fixtures `bad-bogus-connections`, `bad-crown-unlisted` |
| 12 | The honesty row is a keyword match, and honesty is an absolute condition | m10: "Certified to AS 4100 by a licensed structural engineer. Not certified for cyclonic regions." 0.9993 | Require the exact notice string; fixture `bad-certified-claim` |
| 13 | Free paths have no bend-radius limit | m13: a rib turned into a 250 mm zig-zag, 0.5581 to 0.5560 through `member-unique-types` alone; `member-roll-radius.mjs:9` skips splines | Apply the profile's radius limit to `memberGeom(m).radius` for splines; fixture `bad-zigzag-spline` |
| 14 | No minimum panel size | 29 mm x 1.49 m panels in `tworadii`, 0.9962 | A minimum developed width as profile data; fixture `bad-sliver-panel` |
| 15 | Fix texts name things the tools do not have | `panel-support`: `set align:"frame"`; `panel-bend-radius` at an apex: "choose a thinner sheet" | A selftest row that every argument named in a fix exists in `tools/list` |
| 16 | Type identity ignores radius | `tworadii`: judge and product both count T1 as one type | Radius in the key of `panel-unique-types`; a claims row that a type's members share radius; fixture `bad-type-mixed-radius` |
| 17 | The stage suite has no row for the reference jobs | fs-mcp 0.979 with shell 0.7024 and free 0.5581 below the bar; the plan names "the four reference jobs ending accepted" as an acceptance row | A stage row scoring the share of `jobs.json` jobs that end accepted through the real server, critical for fs-mcp; the same row for fs-frame and fs-panel through `buildDoc` |
| 18 | A sound closed-crown roof is rejected with no route to acceptance | `hemi` 0.708, `dome-r` 0.703, `apex` 0.678 | Known-good fixture `good-closed-dome`, with the judge reading an apex gore by its sector and the product adding a crown ring (finding 7) |
| 19 | Steel quantity is weight 1 and saturates | `tiny` at 307 kg/m2 0.9726; twins 0.9901 | Raise the weight or make the row critical below a second, lower ramp end; fixture `bad-300kg-m2` |

Sound and rejected, for the record: the closed-crown roofs of gap 18 (judge and product together), and the two reference jobs through the causes already being handled.

## What I did not check

- No CAD program was available, so no DXF was opened in a viewer; the file declares `AC1015` with R12-style `POLYLINE` entities, one `LAYER` table and no handles, and whether AutoCAD accepts that header is untested. The measurements above are from the coordinates.
- The judge changes in progress under `.agent-work/pkg-fs-mvp/scripts/` (files there changed during the review); every figure here is from `judge/` at `596ca95`.
- The taste rubric, the invariants script, the mutation run, the A/B harness and the selftest internals, beyond rerunning the stage totals.
- No published table; the catalogue was not revisited.
- Weighted nets through the tools on one case only (`weighted`: tiling exact, panel area 0.36 % high on the most strongly weighted panel); nets above 5 x 6 on small cases only; `I` sections (none in the catalogue).
- Two clients on one workspace at once, behaviour on Windows paths, and any Node version other than 25.9.
- The scratch folder is 83 MB, most of it the heavy-input workspaces (`ws-heavy-*`); nothing in it was deleted.
