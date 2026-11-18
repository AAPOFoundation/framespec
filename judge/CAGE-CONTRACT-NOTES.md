# Cage contract notes (fs-judge19, 16 Nov 2026)

These notes settle the names that `.agent-work/pkg-fs-mvp/cage-contract.md` left open, and record what the judge's cage document rows read. The strings are exported from `lib/cage.mjs`, and the selftest sentinel `judge19:names` together with the measure cases `cage-face-limit-key-*`, `cage-skylight-kind` and `cage-branch-crease-kind` pin them. The product uses them exactly as written here.

## Settled names

| What | Settled value | Where in `lib/cage.mjs` |
|---|---|---|
| `class` returned by the `cage.vertex` probe (contract section 3, correction 5) | `smooth-regular`, `sharp-regular` or `irregular` | `VERTEX_CLASSES` |
| `class` of an entry in `measurements.irregular.tightest` | the vertex's kind by its number k of sharp edges (boundary or creased): `smooth` for k = 0 (an extraordinary vertex, as the contract's own example in section 5 has it), `dart` for 1, `crease` for 2, `corner` for 3 or more | `IRREGULAR_KINDS`, `irregularKind(k)` |
| Refusal key of the 400-face limit (correction 4) | `extrude` when the input has an `extrude` key, otherwise `divisions`; the message is `design_new.surface.<key>: the cage would hold N faces; keep it to 400 faces` | `faceLimitKey(surface)` |
| Where a document keeps its measurements | the top-level `measurements` block, where a form-found document keeps its own and where fs-cage-core's `design.ts` writes them; the judge falls back to `surface.measurements` | `checks/design/cage-honest.mjs measurementsOf` |

Every entry of `tightest` is an irregular vertex, so its `cage.vertex` class would always read `irregular`. The kind carries the information an agent needs instead, namely whether the vertex is an extraordinary point of a smooth surface or a corner of an opening or crease.

## Definitions the rows apply where the contract was loose

- **Flat sample.** A lattice sample is flat when its smaller principal curvature magnitude is at most 1e-9 per m (`CAGE_FLAT_PER_M`). `flat_samples` counts those samples, and `max_radius_m` is null when there is any. `min_radius_m` is null only when the larger magnitude is flat at every sample. Where the judge reads null, the row also accepts a reported radius of at least 1e9 m.
- **Tightest four.** Irregular vertices are ranked by the smallest of their five approach radii, and ties are broken by vertex index. Since symmetric cages tie exactly, the row accepts any irregular vertex whose smallest radius is within 2 % of the judge's fourth.
- **Approach radius.** The approach radius at step m (2 to 6) is 1 / max |k| at the parameter 2^-m along the diagonal of each incident face from the vertex, taking the smallest over those faces. The trend is `tightening` when the last radius is under half the first, `flattening` when it is over twice the first, and otherwise `steady`.
- **Face groups.** `faces.groups` gives the primitive's lattice per group (box `bottom` and `top` nx x ny, `x0` and `x1` ny x nz, `y0` and `y1` nx x nz; torus `ring` na x nb), whatever was removed. `faces.removed` is the number of faces of the cage before removal minus the number after it.

## What the design rows read

| Row | Reads |
|---|---|
| `cage-inputs` | the recorded inputs, replayed by `buildCage`: 1, or 0 with the refusal message |
| `cage-honest` (critical) | the recorded `surface.cage` against the replay (vertices within 1e-12 m times the scale, face ids, cycles and sharp edges exactly; any difference scores 0), then `closed`, `openings`, `handles`, `faces.count` and `faces.removed` exactly, with `bounds_m`, `cage_bounds_m`, `area_m2` and `volume_m3` within the tolerances of contract section 9, each ramped to 0 at ten times its tolerance |
| `cage-curvature-flagged` | `irregular.count`, `irregular.by_edges`, the `tightest` entries (vertex, edges, class, position, radii, trend), `min_radius_m` and `max_radius_m` |

`opening_loops`, `faces.groups`, `faces.added`, `min_radius_at`, `flat_samples` and `sampling` are not scored in stage 9. The judge computes the first five so that the fixtures show their form.

## How the judge measures (lib/cage.mjs `cageMeasure`)

The judge refines the whole cage twice, so that the lattice (i/4, j/4) of every face is a set of level-2 vertices, and every level-2 face that touches no original irregular vertex is regular and is read through its window. The other level-2 faces are read by local refinement on their own neighbourhood.

- **Area.** Area is computed by 5 x 5 Gauss quadrature on every level-2 face. A second route, quads of limit points at levels 3 and 4 extrapolated at 1/4, agrees to between 5e-7 and 6e-6 relative.
- **Bounds.** Each level-2 face is sampled at 5 x 5 points, and the three best faces for each of the six extremes are then refined by a shrinking pattern search. The box of all level-3 limit points lies inside the result and, where symmetry puts the extremes on lattice points, agrees with it to 4e-15 m. The torus x and z extremes are also checked by hand from the masks.
- **Radii.** Principal curvatures come from the second fundamental form at a corner of an incident level-2 face. Central differences of evaluated points agree to 1e-4 relative.
- **Volume.** Volume is computed by `volumeOf`, as cage-watertight does it: five levels, or four above 100 faces, extrapolated at 1/4.

## fs-judge20: corrections from review s14 (findings 5 and 6), for the orchestrator to confirm

| Contract item | Was | Now | Why |
|---|---|---|---|
| `cage.curvature` flag on the stub (section 4) | `vertex` was an index into the evaluator's local mesh | `cage.faces[f].v[c]` for the face corner approached (`lib/cage.mjs cornerOf`) | 185 of the 208 flagged corners named the wrong vertex; measure cases `cage-curvature-flag-*` |
| Normal at 2^-20 against the mask normal, 1e-3 rad (section 9, placeholder) | read at 2^-20 against the normal at the vertex | the product's normal against the judge's own at the same parameter, 2^-3 to 2^-12 along each diagonal, within 1e-7 rad (`same_rad`) | the exact surface exceeds 1e-3 rad at valence 6 (1.5e-3) and 7; at the same parameter the right stub reads at most 4.0e-10 rad; below 2^-12 both exact routes lose accuracy to rounding at concave crease corners (1.6e-5 rad at 2^-20) |
| One-sided normals of adjoining faces at a sharp irregular vertex, 1e-6 rad (section 9) | 1e-5 rad at 2^-20 across a smooth edge | retired, replaced by the same-parameter comparison above | the limit surface has no tangent plane at concave crease and boundary corners (0.2 rad on an extrusion with a crease); the right stub scored 0 on an L-shaped opening and an open torus |
| Normals away from irregular vertices (section 8) | not read | the interior (i/4, j/4) lattice of every face against the masks of the whole-cage level-2 refinement, and three off-lattice points of every regular face against the window normal | a product with normals flipped everywhere but near corners passed every row |
| Points between the lattices (section 8, `cage-regular-bicubic`, `cage-convergence`) | the 1/8 and 1/4 lattices only | also three off-lattice points per regular face, and the approach points 2^-3 to 2^-8 at every irregular corner against `approachLimit` | a product exact on the 1/8 lattice and bilinear between passed every row |
| Raw refined vertices: error ratio per level at most 0.5 (section 9, fixed by the roadmap) | 0.5 on every cage | the larger of 0.5 and the subdominant eigenvalue (A_n + 4) / 16 at the cage's smooth vertex of most edges (0.635 at n = 12) | contract inputs make vertices of 12 and 16 edges, where the right stub's raw ratio is 0.513 and 0.548; the eigenvalue formula is recalled, not sourced, and measure cases `cage-raw-ratio-*` pin the ratios under it |
| Reference cages (stage9-plan package 1) | seven, none with a vertex of three or more sharp edges | eight: `box-3-2-1-open-x0-creased` (the open box with `x0-*` creased) | a product using the crease rule at such a vertex passed every row; fs-cage-core's and fs-cage-skin's profiles name their five cages and do not read it |
| Supports on a cage (section 6, `perimeter`) | not read | a support is grounded within 0.05 m of the frame's lowest node or on the boundary loop holding the lowest boundary point | the rule as written makes the only opening of a cage with a roof skylight its perimeter, so a support on the skylight's edge beside low supports reads grounded (1). Stage9-plan package 3a lists a support at a skylight edge as a fault; its case `bad-cage-support-at-skylight` reads 0 only through the hang term, because that support is the only one. Whether `perimeter` should require the loop to lie within the support tolerance of the lowest node is for the orchestrator; no case pins either reading |

The judge's second route for normals and approach points is `lib/cage.mjs approachLimit`: m local refinement steps about a face corner, then the position and tangent masks at the face point made at the last step, which is the limit point at 2^-m along the diagonal (a vertex made inside a face is smooth with four edges, so its masks are exact). It shares no evaluation with the stub's `evaluate`, and measure cases `cage-approach-*` hold the two to 1e-12 m and 1e-10 rad. `CONTRACT_CAGES` in `lib/cage.mjs` holds nine cages built from contract inputs outside the reference set (an L-shaped opening, a torus with a hole and one cut through, valence 6, 7 and 12, an extrusion with a crease, chained extrusions, a checkerboard crease); the right stub scores 1 on all five stage rows over them (selftest part 5c), and fs-cage-core's product scores 1 on every one it can build.

## fs-judge20: what the existing design rows read on a cage document

| Row | Reads on a cage |
|---|---|
| `panel-surface-deviation`, `panel-coverage`, `panel-overlap` (corner guard) | a panel's `face` (a live face id) and `uv`; its corners against S_face at its uv corners, and its cells against the closest point of S inside that face's rectangle (`lib/surface.mjs deviationOf`, `lib/cage.mjs cageClosest`) |
| `panel-coverage` | the panels' area against the judge's Gauss area of the limit surface (`cageMeasure`) |
| `panel-overlap` | the census per live face over that face's parameter square; a panel counts only on its own face |
| `member-on-skin` | the closest point of the limit surface over every face |
| `supports-grounded` | a support within the support tolerance of the frame's lowest node, of the recorded connections and member ends (`low`) or on the boundary loop holding the lowest boundary point (`perimeter`); no other opening |
| `surface-simple` | the level-3 limit mesh (triangles sharing no vertex must not meet) and the recorded cage's own orientation |
| `cage-watertight` (design half, new) | panel edges matched by another panel's edge or lying on a boundary edge of the cage |

`developable-share`, `panel-class-allowed` and `panel-formable` do not dispatch on the surface kind, as the planner found: on the judge's framed cages they read every panel as double-curved, which is what a cage panel is in stage 9. `member-clearance` reads CHS members by their radius alone; its own surface normal for other sections on a cage is not built (`.agent-work/blocked.md`).

## fs-judge22: review s15 findings 2 and 3

| Row | Was | Now | Why |
|---|---|---|---|
| `cage-watertight` (design suite) | weight 3, not critical | critical | a closed torus with one panel deleted was accepted at 0.928, an open box at 0.886 to 0.899. Chosen over panel-coverage reading unmatched edges: this row already measures exactly that, while panel-coverage's area sum moves by 1/N for one missing panel of N, inside its 1 % good gap. Its ramp is a share of edge length, so alone it holds one hole below the bar only up to several hundred panels (0.683 at 1,176 panels); the seam rows below hold a hole of any size |
| `cage-curvature-flagged` | weight 2, not critical | critical | it checks that recorded measurements are true, as `cage-honest` does; approach radii x 1.5 were accepted at 0.950 and `min_radius_m` + 5 % at 0.964 (now 0.574 and 0.797) |
| `divergence`, `kink-angle` | n/a on a cage (its panels carry no `process`) | every panel of a cage is read (`lib/rationalise.mjs seamDesign`, `seamPanel`); borders are paired by `lib/cage.mjs cageEdges`: inside a face as on a patch, across a cage edge by the edge's own parameter from its smaller vertex; an interior stretch no panel covers scores 0 | P1 re-recorded on 3 x 3 with nodes on the skin (14.3 mm off by its cells) was accepted at 0.807 on deviation's ramp alone; it now reads 13.65 mm at its seams and falls to 0.711. A hole scores 0 there at any panel count (divergence is critical, so the total is at most 0.76 x the mean); on a cage a border the judge cannot read (no square grid and not four corners) scores 0 too |
| seam reading on a cage | | an own grid is read on its cells at the stretch's own parameter (`cageGrid`, grid coordinate from its uv rectangle); a piece recorded by corners alone is its 2 x 2 grid, as deviation reads it; kink-angle's chord allowance takes the skin's normals at the cell's lattice corners (`cageNormal`) | the judge has no derivative bounds for a cage, so fs-judge20's surface reading (only for a panel whose cells are within tolerance) never applies on a cage, which is the stricter reading. Honest product cages read 0 mm at every border (guide box, torus, closed box, side-opening box) because neighbours share their border nodes, and every kink is within its allowance |
| `panel-surface-deviation` | a point against the closest point inside its own panel's uv rectangle | a point read over the surface tolerance on that rectangle's edge is searched on over its face, then (if found on the face's edge) over the face's one-ring; the nearest counts (`lib/cage.mjs cageClosestNear`) | review s15 finding 3: P265 of the side-opening box (face y0-3-1, at the concave opening corner) read 9.2 mm; its chord runs over the next face. Now every panel of that box reads within 4.2 mm (the review's dense measure: 4.20 mm). Points at or under the tolerance keep the rectangle reading, the only place the wider search could not change the row's score, which keeps cage scoring time as it was |

Fixtures: `base/cage-s15-guide-box.json`, `cage-s15-torus.json` and `cage-s15-side-opening.json` are product exports at main 85b2a21 (the guide's calls through the tool table; the side-opening box through `buildDoc`, since the call budget refuses it at 65 s), listed in `fixtures/design/fs-judge22.provenance.json`. The review's mutants are suite cases on them; P265 is a known-good deviation case and P265 lifted 25 mm a seeded fault.

## fs-judge23: member ends on a cage

`load-path` now reads every member end on every surface kind (`lib/frame.mjs memberEnds`): an end joins when it lies within the 0.01 m node tolerance of another member's curve (a spline's path, an arc exactly), a support, or a recorded connection naming the member and a second, distinct member through that point. The limit surface is not a join. On the guide's box, rib `E12-13` trimmed 150 mm short of irregular corner vertex 12 along its path, with `connection-10` rewritten without it, had been accepted; it now fails on load-path (cases `bad-cage-rib-trimmed*` and suite `cage-rib-trimmed*-robotic`). A rib that stops short of an irregular vertex must end on another member there or be named in a connection with one; the contract names no cantilevered member, so none is exempt.

## fs-judge25: acute joints by meeting angle, recorded nodes

Wave2-plan.md section 2 (decisions D1 to D3, Fable recommendations under the owner's delegation, reversible) and review s16 finding 3. A node is a recorded acute joint, not a trimmed hub: members keep their full length and end at the node's point, so `load-path`, `memberEnds` and every other row read the same geometry. `member-clearance` reads, at every shared joint, the pair angle (`lib/frame.mjs pairAngle`: the leaving directions of each member at d0 = ra + rb, a spline read through its path points, an arc through its 96 chords) and exempts:

| Pair angle at the joint | Exempt radius |
|---|---|
| 60 degrees or more, or unread | ra + rb + tol, as before |
| 30 to 60, and a connection naming both members carries `node: {angle_deg, zone_m}` that agrees with the judge | (ra + rb) / (2 sin(theta/2)) + tol |
| under 60 otherwise (no agreeing record, or under 30) | min(ra + rb, wa + wb) + tol, wa and wb the oriented outside widths at the joint |

The last line is the s16 addition: the sphere no longer depends on section shape, so the SHS pavilion `pav2s`, accepted at 0.927 only because its circumscribed radius gave a 0.151 m sphere, falls below the bar unless it declares its nodes (base `cage-s16-pav2s`, seeded fault 13), and with honest records it clears. A record agrees when `angle_deg` is within 1 degree of the judge's smallest pair angle at the connection, that angle is at most 61, and `zone_m` lies from the judge's largest pair zone less 1 mm to the largest zone any angle within the tolerance gives (read at max(theta - 1, 30)) plus 1 mm; a false record scores the row 0. Thresholds: `frame.node_min_angle_deg` (30, recalled, not sourced), `frame.node_angle_tol_deg`, `frame.node_zone_tol_m`, explained in `frame.node_note`.

Fixtures: `fixtures/build-cage.mjs` gains `nodeRecord` and `withNodes`, a path-point reader coded apart from the row (bisection on the path, acos of the dot product), and seven framed cages written through `withNodes` (`cage-side-opening-framed` at 4 cells, `cage-branch-framed`, `cage-branch-creased-framed`, `cage-x-n6-framed`, `cage-x-L-opening-framed`, `cage-x-n12-framed`, `cage-x-n7-framed` at 4 cells), six of which carry records (`cage-branch-framed` has no pair under 60 degrees; its smallest is 69.4); `cage-skylight-framed` is unchanged and its records are case ops. Review s16's `pav2` (CHS) and `pav2s` (SHS) are bases (`fs-judge25.provenance.json`).

## fs-judge26: creases as folds, one-tolerance records, carried panel edges, falsified radii

| Row | Was | Now | Why |
|---|---|---|---|
| `kink-angle` (and the kink bound `divergence` shares) | the fold across a declared sharp edge read as a kink of 80 to 90 degrees, so every creased design scored the row 0.35 to 0.40 | across a stretch on a creased cage edge (`cageEdges` pair `sharp`), each sample's kink is the angle between B's normal and A's normal carried through the skin's fold (the least rotation taking the skin's one-sided normal inside A's face to the one inside B's face, `foldRot`); between samples the fold's own turning (`foldTurn`, sampled: a cage has no derivative bounds in the judge) joins the panels' turning in the bound and in the refinement test | fs-cage-ops finding 1. Panels that follow the fold read 0; a panel folded 20 degrees past it reads 20 (case `bad-cage-s26-crease-folded-20deg`); an edge not declared sharp keeps the old reading (`bad-cage-s26-kink-at-smooth-edge`) |
| `divergence` | | unchanged: a crease excuses no seam that opens (`bad-cage-crease-gap-7mm`) | the product's creased documents stay below the bar here: a corner-only flat panel beside a 5-node double panel along a crease that bows (branch-creased and branch-open 49.8 mm, ext-crease 15.3 mm, chained 7.6 mm), a real gap, listed (`bad-cage-s26-flat-beside-curved-crease`) |
| `load-path` (`memberEnds`) | an end joined through a record naming it and another member, each within tol of the record's point: up to 2 x tol | the record route is gone: one tolerance between the end and the other member through the record already puts the end within tol of that member, the direct join | review s16 finding 6: rib E12-13 trimmed 19 mm with its record at the middle of the gap was accepted at 0.976, now 0.724 (`bad-cage-rib-bridged-19mm`); no honest end in the sweep had joined only through a record |
| `panel-support` | two opposite edges carried, an edge carried when both corners lie on members | also every panel side on a frame line carried by a member running along it (within 30 degrees, at every border node or five points of a straight side); a side is on a frame line when the frame runs on along its line just past one of its ends (a quarter of its chord, at most 0.25 m); one such side holds the row at 0.4. The reading is each panel's own, so the preview's bisecting census finds the same count | review s16 finding 6: purlin top-1-0:s1 deleted was accepted at 0.974, now 0.729 (panel-support 0.389, four sides). Chosen over reading spacing against `frame.rules`, which a mutant can rewrite with the deletion and which varies by face on a cage. Not read on a form-found surface (frames there cross panel seams at shallow angles: 16 and 20 such sides on honest exports; read from spec.surface.kind, since the checks see the fitted patch) |
| `cage-curvature-flagged` | each figure ramped from its tolerance to 10 x it | past its tolerance by more than `margin` (0.1 of it) the figure scores 0 | review s16 judge gaps: min_radius_m +4.5 % accepted at 0.819, -4 % at 0.842; both now 0.574. Margin basis: the judge's radius agrees with central differences to 1e-4 relative (re-measured, 2.8e-5 to 1.0e-4 at h = 1e-4) and honest exports read within 4.8e-6 |


## Preview cage form (fs-judge28)

Contract section 7 asks `preview.html` to embed the cage, draw it over the skin with a control labelled "Cage", and mark irregular vertices, without fixing the form. The `preview-cage` row of the export suite (`checks/export/preview-cage.mjs`, reader `lib/preview.mjs previewCage`) reads the form below. It is n/a unless the judged document's `surface.kind` is `cage`, so nothing here applies to other designs, whose previews keep no `cage` key and no Cage control.

**Where.** One key `cage` at the top level of the existing preview-data object (inside the gzip payload when the page uses `encoding: "gzip-base64"`), beside `members` and `panels`:

```json
"cage": {"vertices": [[x, y, z], ...],
         "faces": [[a, b, c, d], ...],
         "sharp": [[a, b], ...],
         "irregular": [v, ...]}
```

| Key | Content | Read against |
|---|---|---|
| `vertices` | every entry of the document's `surface.cage.vertices`, in order, unused vertices included (indices are never renumbered) | each coordinate within `tolerance_m` (1e-6 m) of the document's |
| `faces` | the cycle `v` of every face of `surface.cage.faces`, in the document's order (the live faces; ids follow from the order) | exactly, cycle start and direction included |
| `sharp` | `surface.cage.sharp` as recorded: creased edges `[a, b]` with a < b, sorted; boundary edges are not listed | exactly; the key is required, `[]` when the document has none |
| `irregular` | the indices of the live vertices whose class is `irregular` (contract section 3, `lib/cage.mjs vertexInfo` on the document's cage), ascending; these are the vertices the page marks | exactly; `[]` on a cage with none (the torus) |

The reference is the document's recorded `surface.cage` (cage-honest, critical, holds it to the replay of the inputs); a cage document without one is read against the replay (`buildCage`).

**Encoding.** The cage's vertices are always plain metres, whatever `coordinate_encoding` the page uses: the quantised delta encoding (`quantum_m`) applies to `members[].points` and `panels[].points` only, and `readPreview` decodes those alone. At 400 faces the cage is a few kilobytes, and kept exact it compares within 1e-6 m (a writer that rounds to micrometres stays inside; JSON round-trips a double exactly, so an honest copy reads 0). The seeded 5 mm move is 5,000 times that.

**Markers.** The irregular-vertex markers are drawn from `cage.irregular`, indices into `cage.vertices`, never from a list of positions. A second marker style at recorded nodes (`connections[].node`, fs-cage-view) may be added as `cage.nodes`, a list of connection ids; it is not judged in this wave and is the only other key the row admits inside `cage`.

**The control in the static tree** (`lib/preview.mjs staticTree`, as the other rows read the page). Exactly one element carries `id="cage"`; it is an `<input type="checkbox">`, without `disabled`, outside every hidden context (`hidden`, `popover`, a closed `details` or `dialog`, `template`, `noscript` and the rest of `HIDDEN_CONTEXT`), and labelled "Cage": either it sits inside a `<label>` whose shown text is exactly `Cage`, or one `<label for="cage">` has that text. The product's nav already writes `<label><input id="frame" type="checkbox" checked>Frame</label>`; `<label><input id="cage" type="checkbox" checked>Cage</label>` beside it is the form. Whether it is checked at load is not judged.

**One copy.** The judge never runs the page, so "drawn from the embedded cage" is read statically:

1. the page holds no data block besides `preview-data`: every other `<script>` has no `type` attribute or `type="text/javascript"`;
2. inside the payload no other key is named `cage`, `vertices`, `faces`, `sharp` or `irregular`, and no array of three or more numeric triples stands anywhere except `cage.vertices`, `members[].points` and `panels[].points`;
3. the executable script text (non-data scripts and `on*` attributes) reads `.cage` at least once and holds no list of more than eight numeric triples (today's runtime has two palettes of exactly eight), no run of twelve or more comma-separated numbers, and no token of 64 or more base64 characters.

What a static reading cannot see: a runtime that reads `data.cage` and then draws other geometry computed from it (moved, mirrored or rebuilt), or that hides the wireframe by style. Those are for the reviewer, who opens the page in a browser in both colour modes and at phone width (wave2-plan.md section 4, fs-cage-view).

**Scoring.** The row scores 1 when the embedded cage, the markers, the control and the one-copy rule all hold, and 0 otherwise; the evidence names each failed part (`absent`, `vertices`, `faces`, `sharp`, `irregular`, `control`, `copies`). Weight 3 in the export suite, not critical (whether it should be is the orchestrator's). The six other preview rows read a cage preview as before; `preview-geometry` reads a cage panel's corners against S_face at its uv corners (`lib/cage.mjs panelFace`, as `lib/surface.mjs patchCornerDeviation` does), where it read every cage panel as unmatched before fs-judge28.
