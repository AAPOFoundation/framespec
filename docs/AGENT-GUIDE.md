# Framespec agent guide
Scope: one surface (extrude/revolve/patch/formfind). Closed bodies, joins and bottom-closing revolves are unsupported. Overhangs and re-entrant forms allowed except formfind; check penalises self-crossings.
Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.
`design_new`→`frame_set`→`panels_set`→`design_export`: status/score/accepted yes/no/three worst fixes; incomplete: stage_score. Edit one rule; low scores export.
`design_score`: checks/profiles; `design_describe`: rules/lists. Omit `design` if unique. New: `surface` XOR `spec`; replace: `name`, `replace` true, `surface` or full `spec`; surface-only drops frame/panels.
`catalog_find` by `kind`: sections/sheets/limits/profiles. m, z up; sections mm. Spacings: maxima. Patch/formfind ribs v, purlins u. `supports` (patch/formfind only): low default (ends ≤0.05 m above sampled perimeter min); perimeter: boundary ends.
docs/DESIGN-DOC.md.
First four: judge/jobs.json. New/frame below bar; panels/score/export ≥0.8, limited_by null.
### Vault: 6 m span, 2.4 m rise, 9 m length
```json
[["design_new",{"name":"vault","surface":{"kind":"extrude","arch":{"span_m":6,"rise_m":2.4},"length_m":9}}],["frame_set",{"rib_section":"SHS100x100x5.0","rib_spacing_m":3,"purlin_section":"SHS75x75x4.0","purlin_spacing_m":1.2}],["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],["design_score",{}],["design_export",{"format":"schedule"}]]
```
Totals: 0.2156, 0.5558, 0.9996, 0.9996, 0.9996. Frame: 32 members, 2 types, 1083.78 kg. Panels: 42, 1 type.
### Shell: 8 m span, 3 m rise, 12 m length
```json
[["design_new",{"name":"shell","surface":{"kind":"extrude","arch":{"span_m":8,"rise_m":3,"haunch_radius_m":1.5},"length_m":12}}],["frame_set",{"rib_section":"SHS100x100x5.0","rib_spacing_m":3,"purlin_section":"SHS75x75x4.0","purlin_spacing_m":1.2}],["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],["design_score",{}],["design_export",{"format":"schedule"}]]
```
Totals: 0.2156, 0.5559, 0.9994, 0.9994, 0.9994. Frame: 64 members, 3 types, 1891.86 kg. Panels: 80, 2 types.
### Cone: 6 m diameter, 1.5 m rise, open crown
```json
[["design_new",{"name":"cone","surface":{"kind":"revolve","profile":{"start":[3,0],"segments":[{"to":[1,1.5]}]}}}],["frame_set",{"rib_section":"SHS75x75x4.0","rib_spacing_m":1.2,"purlin_section":"CHS88.9x4.0","purlin_spacing_m":2.5}],["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],["design_score",{}],["design_export",{"format":"schedule"}]]
```
Totals: 0.2156, 0.5528, 0.9994, 0.9994, 0.9994. Frame: 51 members, 3 types, 571.16 kg. Panels: 16, 1 type.
### Free: 6 x 6 m patch
```json
[["design_new",{"name":"free","profile":"robotic-forming","surface":{"kind":"patch","size_m":[6,6],"heights_m":[[0,1,1,0],[1,3,3,1],[1,3,3,1],[0,1,1,0]]}}],["frame_set",{"rib_section":"CHS88.9x4.0","rib_spacing_m":1.2,"purlin_section":"CHS88.9x4.0","purlin_spacing_m":1.2}],["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],["design_score",{}],["design_export",{"format":"schedule"}]]
```
Totals: 0.2464, 0.5472, 0.9776, 0.9776, 0.9776. Frame: 14 members, 4 types, 759.02 kg. Panels: 40, 7 types.
### Formfind: four edges
```json
[["design_new",{"name":"four-edges","profile":"robotic-forming","surface":{"kind":"formfind","plan":{"size_m":[6,6]},"grid":[8,8],"supports":{"edges":["u0","u1","v0","v1"],"corners":[]},"q_ratio":[1,1],"edge_q_ratio":4,"rise_m":1,"load_kpa":1}}],["frame_set",{"rib_section":"CHS88.9x4.0","rib_spacing_m":1.2,"purlin_section":"CHS88.9x4.0","purlin_spacing_m":1.2}],["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],["design_score",{}],["design_export",{"format":"json"}]]
```
Totals: 0.3938, 0.5597, 0.9785, 0.9785, 0.9785.
### Formfind: two edges, cables
```json
[["design_new",{"name":"edge-cables","profile":"robotic-forming","surface":{"kind":"formfind","plan":{"size_m":[6,6]},"grid":[8,8],"supports":{"edges":["u0","u1"],"corners":[]},"q_ratio":[1,1],"edge_q_ratio":4,"rise_m":1,"load_kpa":1}}],["frame_set",{"rib_section":"CHS88.9x4.0","rib_spacing_m":1.2,"purlin_section":"CHS88.9x4.0","purlin_spacing_m":1.2}],["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],["design_score",{}],["design_export",{"format":"json"}]]
```
Totals: 0.3938, 0.5533, 0.9683, 0.9683, 0.9683.
Both accepted; formfind checks 1; conventional-2026 rejects spline ribs.
## Fabrication profiles
Profiles/limits: `catalog_find`; unverified.
|Profile|Shapes/panels|Radius/depth min (ratio)|Other|
|---|---|---|---|
|conventional-2026|Straight/arcs; flat/single; double: cold-bent or moulded|SHS/RHS 10, CHS 8, I 20|Catalogue only; no printed nodes|
|robotic-forming|Also splines; double: robotic|All families 3|Custom sections/printed nodes; radius 0.3 m|
Stock 12 m; edge 0.02 m/side; surface/support tolerance 0.005/0.05 m. Robotic weights: catalogue 1 noncritical, types 2.
Free profiles (robotic build):
```json
{"profiles":{"conventional-2026":{"total":0.5242,"accepted":"no","limited_by":"member-shape-allowed","scope":"fabrication only; not a strength check"},"robotic-forming":{"total":0.9776,"accepted":"yes","limited_by":null,"scope":"fabrication only; not a strength check"}}}
```
## Cladding processes
panels_set records a process on every panel: flat pieces flat, cylinders/cones cold-bent, doubles flat, cold-bent, robotic or moulded (shared moulds by greedy cover; conventional-2026 needs 2). Bays split independently; T-junctions are measured piecewise. Block rationalised: counts, worst fit/kink/divergence, unformable.
## Read the scorecard
Weights: conventional-2026; C critical. Total = mean × (0.6 + 0.4 × weakest critical).
| Check id | Weight | Lowered by; fix |
|---|---:|---|
| formfind-net | 3 C | Formfind fit; refit |
| formfind-honest | 3 C | False metrics; recompute |
| formfind-rise | 2 | Rise error >1%; refit |
| formfind-inputs | 2 | Invalid inputs/supports; refuse |
| doc-wellformed | 2 C | Incomplete; finish frame/panels |
| section-in-catalog | 3 C | Unknown steel; use catalogue |
| member-shape-allowed | 3 C | Spline; arcs/other `profile` |
| member-roll-radius | 3 C | Tight bend; flatten/shallow section |
| member-stock-length | 2 C | Long; cut spacing; ribs autosplit |
| member-claims | 2 | Bad claims; rerun frame |
| member-unique-types | 1 | Varied; repeat form/spacing |
| panel-fits-sheet | 3 C | Oversize; cut smaller/larger sheet |
| panel-bend-radius | 3 C | Tight bend; flatten/change sheet |
| panel-surface-deviation | 3 C | Off-surface; lower panel bounds |
| panel-coverage | 3 C | Coverage; rerun panels |
| panel-claims | 2 | Bad claims; rerun panels/review |
| panel-unique-types | 1 | Varied cuts; regularise bays |
| panel-class-allowed | 3 C | Curvature; edit surface/profile |
| developable-share | 1 | Double curvature; extrude/revolve |
| steel-intensity | 1 | Heavy; widen/lighten; recheck |
| load-path | 3 C | Disconnected; edit form/supports |
| panel-support | 2 C | Unsupported seams; closer spacing |
| connections-listed | 2 C | Bad joints; list contacts |
| supports-grounded | 2 C | Bad supports; edit form/supports |
| member-on-skin | 2 C | Off-skin; edit form/frame |
| member-overlap | 2 C | Doubled steel; remove |
| crown-cap | 3 C | Bad cap; match ring radius/plane |
| member-clearance | 3 C | Collision; separate/resolve |
| surface-simple | 3 C | Crossings; edit `profile`/`control` |
| panel-overlap | 3 C | Double coverage; repair |
| panel-min-size | 2 C | Slivers; edit bays/bounds |
| steel-excess | 2 C | Heavy; lighten/widen; recheck |
| prelim-span-depth | 3 C | Preliminary: shallow; deepen/shorten |
| connections-resolved | 0 | Unresolved; engineer designs |
| prelim-purlin-deflection | 2 C | Preliminary: deflection; shorten/deepen/supports |
| prelim-purlin-bending | 2 C | Preliminary: stress; shorten/deepen |
| honesty-notice | 2 C | No notice/label; repair |
| approval-flagged | 2 C | No flag; auto for splines |
| mould-reuse | 3 C | Misfit/excess moulds; re-pose/reuse |
| surface-deviation | 3 C | Off-surface; closer mould |
| kink-angle | 2 | Kinked; re-pose/closer moulds |
| divergence | 2 | Seam gap; re-pose/closer |
| panel-formable | 3 C | Unformable; change process |
| panel-envelope | 3 C | Exceeds machine; split panel |
Preliminary: beams/cantilevers; arches span/depth. No buckling/thrust/wind/combinations.
## Rationalise a free form
Copy free's `spec`; replace `surface` below; `design_new` with new `name`; `frame_set`: both CHS88.9x4.0, ribs 3 m, purlins 1.2 m.
```json
{"kind":"extrude","arch":{"span_m":6,"rise_m":2.4},"length_m":6}
```
| Stage | Member types | Panel types | Developable share | Steel kg/m² | Score |
|---|---:|---:|---:|---:|---:|
| Free recipe | 4 | 7 | 0 | 17.97 | 0.9776 |
| Replace surface only | 2 | 1 | 1 | 16.45 | 0.9995 |
| Widen ribs to 3 m | 2 | 1 | 1 | 12.26 | 0.9988 |
All pass. Free: beam checks n/a; arch check 1. Both extrusions: all three preliminary checks 1. Final deflection: 2.6 mm against 12 mm.
Form: tool.arg: what; fix. judge/jobs.json cases:
| Case | Cause; remedy |
|---|---|
| rise-over-half-span | 4 m rise on 6 m span; `rise_m` ≤3 m |
| unknown-section | Unknown steel; `catalog_find` sections |
| spacing-zero | Zero spacing; ribs 0.3-12 m |
| unknown-sheet | Unknown sheet; `catalog_find` sheets |
| export-escape | Path traversal; use `out` latest |
| unknown-design | No design; select/create |
| unknown-argument | Extra colour; remove key |
| patch-too-small | 2x2 net; provide >=4x4 heights |
| unknown-profile | Use conventional-2026/robotic-forming |
| patch-all-identical | Coincident; spread out |
`design_export`: `format`, `out` (latest); workspace/designs/<id>/exports/<out>/; bytes/SHA-256.
| Format | Contents |
|---|---|
| json | design.json: geometry/rules/loads/spec; regenerable |
| schedule | members/panels/types/moulds.csv: quantities/dimensions, process/mould, notice/identity |
| dxf | patterns.dxf: mm cuts; forming.csv: double sizes/radius; grids in json |
| svg | plan/elevation.svg; large drawings thin type labels |
| preview | preview.html: 3D; colours type/problems; open after edits |
Crown minimum 0.1 m (unverified). Equal bays; panel_support counts seams lacking two carried edges. Oversize caps: shallower ring/profile. No DXF nesting/connections
