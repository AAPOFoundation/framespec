# Framespec agent guide

Framespec models curved steel frames and aluminium panels through MCP. It returns geometry, schedules and fabrication scores. It does not certify: structural figures are preliminary; a licensed structural engineer verifies the structure before fabrication.

Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.

Call `design_new`, `frame_set`, `panels_set`; read score, change one rule, then `design_export`. Every edit returns score with total, bar, accepted, limited_by and the three lowest weighted checks below 1, each with a fix (fewer when fewer need fixes). A low score is information and never a refusal.
Use `design_score` for checks/profiles; `design_describe` for rules/lists. Omit `design` only with one design. Edits replace rules; resend required arguments. Frame edits rebuild panels. Replace an existing `name` via `design_new` with `replace` and complete `spec`.
`catalog_find` reads sections/sheets/limits/profiles via `kind`. Coordinates: m, z up; sections: mm. `rib_spacing_m`/`purlin_spacing_m` are maxima. Patch ribs follow v, purlins u. `supports` defaults to low (ends within 0.05 m of the sampled lowest perimeter); perimeter selects all boundary ends for review.
Normals face outward. Purlins include profile joints; ribs split at stock length. Axis-reaching revolves get a crown ring/cap. Limits: 20,000 members, 50,000 panels, 64 × 64 net; coarsen if refused.

These [tool, arguments] arrays copy judge/jobs.json; use fresh workspaces. _m means metres; scores/counts are dimensionless. Totals follow call order: new/frame are accepted false, panels/score/export true. Final bar is 0.8, limited_by null; each export writes the three schedule CSVs listed below.

### Vault: 6 m span, 2.4 m rise, 9 m length

```json
[["design_new",{"name":"vault","surface":{"kind":"extrude","arch":{"span_m":6,"rise_m":2.4},"length_m":9}}],
  ["frame_set",{"rib_section":"SHS100x100x5.0","rib_spacing_m":3,"purlin_section":"SHS75x75x4.0","purlin_spacing_m":1.2}],
  ["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],
  ["design_score",{}],
  ["design_export",{"format":"schedule"}]]
```
Totals: 0.1269, 0.5269, 0.9993, 0.9993, 0.9993. Frame: 32 members, 2 types, 1083.78 kg. Panels: 42, 1 type.

### Shell: 8 m span, 3 m rise, 12 m length

```json
[["design_new",{"name":"shell","surface":{"kind":"extrude","arch":{"span_m":8,"rise_m":3,"haunch_radius_m":1.5},"length_m":12}}],
  ["frame_set",{"rib_section":"SHS100x100x5.0","rib_spacing_m":3,"purlin_section":"SHS75x75x4.0","purlin_spacing_m":1.2}],
  ["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],
  ["design_score",{}],
  ["design_export",{"format":"schedule"}]]
```
Totals: 0.1269, 0.5269, 0.9991, 0.9991, 0.9991. Frame: 64 members, 3 types, 1891.86 kg. Panels: 80, 2 types.

### Cone: 6 m diameter, 1.5 m rise, open crown

```json
[["design_new",{"name":"cone","surface":{"kind":"revolve","profile":{"start":[3,0],"segments":[{"to":[1,1.5]}]}}}],
  ["frame_set",{"rib_section":"SHS75x75x4.0","rib_spacing_m":1.2,"purlin_section":"CHS88.9x4.0","purlin_spacing_m":2.5}],
  ["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],
  ["design_score",{}],
  ["design_export",{"format":"schedule"}]]
```
Totals: 0.1269, 0.5150, 0.9985, 0.9985, 0.9985. Frame: 48 members, 3 types, 549.94 kg. Panels: 16, 1 type.

### Free: 6 m × 6 m patch

```json
[["design_new",{"name":"free","profile":"robotic-forming","surface":{"kind":"patch","size_m":[6,6],"heights_m":[[0,1,1,0],[1,3,3,1],[1,3,3,1],[0,1,1,0]]}}],
  ["frame_set",{"rib_section":"CHS88.9x4.0","rib_spacing_m":1.2,"purlin_section":"CHS88.9x4.0","purlin_spacing_m":1.2}],
  ["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],
  ["design_score",{}],
  ["design_export",{"format":"schedule"}]]
```
Totals: 0.1500, 0.5120, 0.9620, 0.9620, 0.9620. Frame: 14 members, 4 types, 759.92 kg. Panels: 36, 6 types.

## Fabrication profiles

Profiles: data/profiles/*.json; `catalog_find` profiles/limits. Every limit there is an unverified parameter.

| Profile | Shapes and panels | Radius/depth minimum, dimensionless | Other rules |
|---|---|---|---|
| conventional-2026 | Straight and arc members; flat and single-curved panels | SHS/RHS 10, CHS 8, I 20 | Catalogue only; no printed nodes |
| robotic-forming | Also spline members and double-curved panels | All families 3 | Custom sections/printed nodes; forming radius 0.3 m |

Both: stock 12 m; edge allowance 0.02 m/side; surface/support tolerance 0.005/0.05 m. Tools use catalogue members/unresolved connections. Robotic-forming: section-in-catalog weight 1, noncritical; type weights 2.
Free profiles block (conventional panel-class-allowed also scores 0):

```json
{"profiles":{"conventional-2026":{"total":0.5038,"accepted":false,"limited_by":"member-shape-allowed","scope":"fabrication score only; not a strength check"},
  "robotic-forming":{"total":0.962,"accepted":true,"limited_by":null,"scope":"fabrication score only; not a strength check"}}}
```

## Read the scorecard

Weights: conventional-2026; C: critical. Total = weighted mean × weakest critical factor (0.6 + 0.4 × score). Connectivity/panel-corner support do not measure strength or fixing adequacy.

| Check id | Weight | What lowers it; change to try |
|---|---:|---|
| doc-wellformed | 2 C | Incomplete document; complete `spec`, `frame_set`, `panels_set`. |
| section-in-catalog | 3 C | Unknown section; use catalogue `rib_section`/`purlin_section`. |
| member-shape-allowed | 3 C | Disallowed spline; use arc `surface` or change `profile`. |
| member-roll-radius | 3 C | Tight radius; flatten `surface` or use shallower sections. |
| member-stock-length | 2 | Long piece; reduce `rib_spacing_m`; ribs split automatically. |
| member-claims | 2 | Incorrect length/mass; regenerate via `frame_set`. |
| member-unique-types | 1 | Distinct lengths/radii; repeat `surface` and spacings. |
| panel-fits-sheet | 3 C | Oversize; lower `max_width_m`/`max_length_m` or enlarge `sheet`. |
| panel-bend-radius | 3 C | Tight curvature; flatten `surface` or change `sheet` radius limit. |
| panel-surface-deviation | 3 C | Off-surface panels; lower `max_width_m`/`max_length_m`. |
| panel-coverage | 3 C | Wrong covered area; rerun `panels_set`. |
| panel-claims | 2 | Incorrect sizes/area; rerun `panels_set`, review residuals. |
| panel-unique-types | 1 | Distinct sizes; regularise `max_width_m`/`max_length_m` and bays. |
| panel-class-allowed | 3 C | Disallowed curvature; change `surface` or `profile`. |
| developable-share | 1 | Double curvature; use extrude/revolve `surface`. |
| steel-intensity | 1 | High kg/m²; widen spacings/lighten sections; recheck structure. |
| load-path | 3 C | Disconnected members; revise `surface` or real `supports`. |
| panel-support | 2 | Corners off frame; match `purlin_spacing_m` to seams. |
| connections-resolved | 0 | Unresolved joints; no tool remedy; engineer design required. |
| prelim-purlin-deflection | 2 C | **Preliminary:** deflection; reduce `rib_spacing_m`/deepen `purlin_section`. |
| prelim-purlin-bending | 2 C | **Preliminary:** stress; reduce `rib_spacing_m`/deepen `purlin_section`. |
| honesty-notice | 2 C | Missing notice/load label; automatic in exports; repair hand documents. |
| approval-flagged | 2 C | Missing engineer-review flag; automatic for generated splines. |

Preliminary checks cover non-arc purlin spans/cantilevers under uniform load, omitting buckling, wind and load combinations. Ribs, rafters and rings have no strength check. Area coverage cannot exclude matching gaps/overlaps.

## Rationalise a free form

Repeat profiles/bays to reduce unique_types. Extrusions/conical forms raise developable share; smaller panels do not remove double curvature. Widen bays/lighten sections to lower kg/m², subject to preliminary checks and engineer review.
Export free as json; copy spec, replacing only `surface` below. Keep sections, 1.2 m spacings, sheet and profile; call `design_new` with complete `spec` and new `name`. Shape and extent change. Then `frame_set`: both CHS88.9x4.0 sections, `rib_spacing_m` 3 m, `purlin_spacing_m` 1.2 m.

```json
{"kind":"extrude","arch":{"span_m":6,"rise_m":2.4},"length_m":6}
```

| Measured stage | Member types | Panel types | Developable share | Steel kg/m² | Score |
|---|---:|---:|---:|---:|---:|
| Free recipe | 4 | 6 | 0 | 17.99 | 0.9620 |
| Replace surface only | 2 | 1 | 1 | 16.45 | 0.9992 |
| Widen ribs to 3 m | 2 | 1 | 1 | 12.26 | 0.9980 |

All are accepted; both preliminary rows stay 1. Final deflection: 2.6 mm against 12 mm. Fewer pieces can lower type-repetition score.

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

`design_export` uses `format` below and `out` latest by default. Files: workspace/designs/<id>/exports/<out>/, with id/hash/notice; results give paths/bytes/SHA-256.

| Format | Contents and reader |
|---|---|
| json | design.json: geometry, rules, loads, spec; agents/reviewers/scorer. Recreate from exported spec. |
| schedule | members.csv, panels.csv, types.csv: quantities/dimensions for estimators and fabricators. |
| dxf | patterns.dxf: mm outlines per developable type for cladding review. Double-curved types get forming.csv sizes/radius; grids remain in json. |
| svg | plan.svg, elevation.svg: visual review; large drawings may thin panels by type and say so. |

DXF omits nesting/connections. Verify: node --test packages/mcp/test/docs.test.ts.
