# Framespec agent guide

Framespec: one surface: extrusion, revolution or patch. Closed bodies and joined surfaces are not supported. Overhangs and re-entrant forms are allowed; the surface check penalises self-crossings.

Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.

Call `design_new`, `frame_set`, `panels_set`, then `design_export`. Results: status, score, accepted (yes/no text), three worst fixes; incomplete scores carry stage_score. Change one rule; low scores export.
`design_score`: checks/profiles; `design_describe`: rules/lists. Omit `design` with one design. Edits replace rules/rebuild panels. `design_new`: exactly one of `surface` or `spec`. Replacing `name` requires `replace` and complete `spec`.
`catalog_find`: sections/sheets/limits/profiles by `kind`. Coordinates: m, z up; sections: mm. `rib_spacing_m`/`purlin_spacing_m` are maxima. Patch ribs follow v, purlins u. `supports` defaults to low (ends within 0.05 m of sampled lowest perimeter); perimeter selects boundary ends.
Outward normals; stock-length rib splits. Axis-reaching revolves get a crown ring/cap at max(sheet rule, ring-section bend rule), named in notes. Limits: 20,000 members, 50,000 panels, 64 × 64 net.

Recipes: judge/jobs.json; fresh workspaces. Totals follow calls: new/frame below bar, panels/score/export pass 0.8; limited_by null.
### Vault: 6 m span, 2.4 m rise, 9 m length

```json
[["design_new",{"name":"vault","surface":{"kind":"extrude","arch":{"span_m":6,"rise_m":2.4},"length_m":9}}],
  ["frame_set",{"rib_section":"SHS100x100x5.0","rib_spacing_m":3,"purlin_section":"SHS75x75x4.0","purlin_spacing_m":1.2}],
  ["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],
  ["design_score",{}],
  ["design_export",{"format":"schedule"}]]
```
Totals: 0.2156, 0.5529, 0.9995, 0.9995, 0.9995. Frame: 32 members, 2 types, 1083.78 kg. Panels: 42, 1 type.
### Shell: 8 m span, 3 m rise, 12 m length

```json
[["design_new",{"name":"shell","surface":{"kind":"extrude","arch":{"span_m":8,"rise_m":3,"haunch_radius_m":1.5},"length_m":12}}],
  ["frame_set",{"rib_section":"SHS100x100x5.0","rib_spacing_m":3,"purlin_section":"SHS75x75x4.0","purlin_spacing_m":1.2}],
  ["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],
  ["design_score",{}],
  ["design_export",{"format":"schedule"}]]
```
Totals: 0.2156, 0.5529, 0.9993, 0.9993, 0.9993. Frame: 64 members, 3 types, 1891.86 kg. Panels: 80, 2 types.
### Cone: 6 m diameter, 1.5 m rise, open crown

```json
[["design_new",{"name":"cone","surface":{"kind":"revolve","profile":{"start":[3,0],"segments":[{"to":[1,1.5]}]}}}],
  ["frame_set",{"rib_section":"SHS75x75x4.0","rib_spacing_m":1.2,"purlin_section":"CHS88.9x4.0","purlin_spacing_m":2.5}],
  ["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],
  ["design_score",{}],
  ["design_export",{"format":"schedule"}]]
```
Totals: 0.2156, 0.5494, 0.9993, 0.9993, 0.9993. Frame: 48 members, 3 types, 549.94 kg. Panels: 16, 1 type.
### Free: 6 m × 6 m patch

```json
[["design_new",{"name":"free","profile":"robotic-forming","surface":{"kind":"patch","size_m":[6,6],"heights_m":[[0,1,1,0],[1,3,3,1],[1,3,3,1],[0,1,1,0]]}}],
  ["frame_set",{"rib_section":"CHS88.9x4.0","rib_spacing_m":1.2,"purlin_section":"CHS88.9x4.0","purlin_spacing_m":1.2}],
  ["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],
  ["design_score",{}],
  ["design_export",{"format":"schedule"}]]
```
Totals: 0.2464, 0.5434, 0.9735, 0.9735, 0.9735. Frame: 14 members, 4 types, 759.92 kg. Panels: 36, 6 types.
## Fabrication profiles

Profiles: data/profiles/*.json; `catalog_find` profiles/limits. Unverified limits.

| Profile | Shapes and panels | Radius/depth minimum, dimensionless | Other rules |
|---|---|---|---|
| conventional-2026 | Straight and arc members; flat and single-curved panels | SHS/RHS 10, CHS 8, I 20 | Catalogue only; no printed nodes |
| robotic-forming | Also spline members and double-curved panels | All families 3 | Custom sections/printed nodes; forming radius 0.3 m |

Stock 12 m, edge 0.02 m/side, surface/support tolerance 0.005/0.05 m; joints unresolved. Robotic: section-in-catalog weight 1, noncritical; type weights 2.
Free profiles (conventional panel-class-allowed: 0):
```json
{"profiles":{"conventional-2026":{"total":0.533,"accepted":"no","limited_by":"member-shape-allowed","scope":"fabrication only; not a strength check"},"robotic-forming":{"total":0.9735,"accepted":"yes","limited_by":null,"scope":"fabrication only; not a strength check"}}}
```
## Read the scorecard

Weights: conventional-2026; C: critical. Total = mean × (0.6 + 0.4 × weakest critical score). Connectivity is not strength.

| Check id | Weight | What lowers it; change to try |
|---|---:|---|
| doc-wellformed | 2 C | Incomplete document; complete `spec`, `frame_set`, `panels_set`. |
| section-in-catalog | 3 C | Unknown section; catalogue `rib_section`/`purlin_section`. |
| member-shape-allowed | 3 C | Disallowed spline; arc `surface` or change `profile`. |
| member-roll-radius | 3 C | Tight radius; flatten `surface` or use shallower sections. |
| member-stock-length | 2 C | Long piece; reduce `rib_spacing_m`; ribs split automatically. |
| member-claims | 2 | Incorrect length/mass; regenerate via `frame_set`. |
| member-unique-types | 1 | Varied lengths/radii; repeat `surface` and spacings. |
| panel-fits-sheet | 3 C | Oversize; lower `max_width_m`/`max_length_m` or enlarge `sheet`. |
| panel-bend-radius | 3 C | Tight curvature; flatten `surface` or change `sheet` radius limit. |
| panel-surface-deviation | 3 C | Off-surface panels; lower `max_width_m`/`max_length_m`. |
| panel-coverage | 3 C | Wrong coverage; rerun `panels_set`. |
| panel-claims | 2 | Wrong sizes/area; rerun `panels_set`, review residuals. |
| panel-unique-types | 1 | Distinct sizes; regularise `max_width_m`/`max_length_m` and bays. |
| panel-class-allowed | 3 C | Disallowed curvature; change `surface` or `profile`. |
| developable-share | 1 | Double curvature; use extrude/revolve `surface`. |
| steel-intensity | 1 | High kg/m²; widen spacings/lighten sections; recheck structure. |
| load-path | 3 C | Disconnected members; revise `surface` or real `supports`. |
| panel-support | 2 C | Unsupported seams; closer `frame_set` `rib_spacing_m`/`purlin_spacing_m`. |
| connections-listed | 2 C | Missing/off-member joint; list all member contacts. |
| supports-grounded | 2 C | Elevated/interior supports; revise `surface` or `supports`. |
| member-on-skin | 2 C | Off-skin member; revise `surface` or frame. |
| member-overlap | 2 C | Duplicate steel; remove coincident member geometry. |
| surface-simple | 3 C | Self-crossing skin; revise `profile` or patch `control`. |
| panel-overlap | 3 C | Repeated coverage; repair panels. |
| panel-min-size | 2 C | Sliver panels; revise bays or panel bounds. |
| steel-excess | 2 C | Excess kg/m²; lighten sections/widen bays; recheck. |
| prelim-span-depth | 3 C | **Preliminary:** shallow arch; deepen section or shorten span. |
| connections-resolved | 0 | Unresolved joints; no tool remedy; engineer design required. |
| prelim-purlin-deflection | 2 C | **Preliminary:** beam deflection; shorten span/deepen section or review actual `supports`. |
| prelim-purlin-bending | 2 C | **Preliminary:** stress; shorten span/deepen section. |
| honesty-notice | 2 C | Missing notice/load label; automatic in exports; repair hand documents. |
| approval-flagged | 2 C | Missing engineer-review flag; automatic for generated splines. |

Preliminary checks: beams/cantilevers of any role; arches use span/depth. Excludes buckling, thrust, wind and load combinations.
## Rationalise a free form

Copy free’s `spec`; replace `surface` below; `design_new` with new `name`. `frame_set`: both CHS88.9x4.0, `rib_spacing_m` 3 m, `purlin_spacing_m` 1.2 m.
```json
{"kind":"extrude","arch":{"span_m":6,"rise_m":2.4},"length_m":6}
```

| Measured stage | Member types | Panel types | Developable share | Steel kg/m² | Score |
|---|---:|---:|---:|---:|---:|
| Free recipe | 4 | 6 | 0 | 17.99 | 0.9735 |
| Replace surface only | 2 | 1 | 1 | 16.45 | 0.9994 |
| Widen ribs to 3 m | 2 | 1 | 1 | 12.26 | 0.9986 |

All pass. Free: beam checks n/a; arch check 1. Both extrusions: all three preliminary checks 1. Final deflection: 2.6 mm against 12 mm.
Form: tool.arg: what; fix. All ten judge/jobs.json cases:

| Case | Cause and remedy |
|---|---|
| rise-over-half-span | 4 m rise on 6 m span; set `rise_m` at most 3 m. |
| unknown-section | Unknown steel; use `catalog_find` sections. |
| spacing-zero | Zero rib spacing; use `rib_spacing_m` from 0.3 m to 12 m. |
| unknown-sheet | Unknown sheet; use `catalog_find` sheets. |
| export-escape | Path traversal; use `out` latest. |
| unknown-design | Missing design; select `design` or call `design_new`. |
| unknown-argument | Extra colour key; remove it from `panels_set`. |
| patch-too-small | 2 × 2 height net; supply rectangular `heights_m` of at least 4 × 4. |
| unknown-profile | Unknown profile; select conventional-2026 or robotic-forming. |
| patch-all-identical | Coincident points; spread `control` over positive area. |

`design_export`: choose `format`; `out` defaults latest. Path: workspace/designs/<id>/exports/<out>/; returns bytes/SHA-256.

| Format | Contents and reader |
|---|---|
| json | design.json: geometry, rules, loads, spec; recreate from spec. |
| schedule | members.csv, panels.csv, types.csv: quantities/dimensions; labelled notice/identity metadata column, even in empty headers; no comment rows. |
| dxf | patterns.dxf: mm developable outlines; forming.csv: double-curved sizes/radius; grids in json. |
| svg | plan.svg, elevation.svg: large drawings label thinning by type. |

Cone sizes bound joint-inset DXF cuts. Crown min_panel_width_m: 0.1 m unverified default; smaller cuts refused. Bays divide evenly; panel_support counts panels lacking two carried edges and explains why. Oversize caps need shallower ring sections/profiles. DXF omits nesting/connections.

## Show the 3D preview
`design_export` adds preview.html. Open its path for the user after framing/panelling or complex form changes. Colours: schedule type or scorer problems. Large files round to 0.00001 m; geometry retained.
