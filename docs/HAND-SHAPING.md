# Optional hand shaping and score reference
Read [AGENT-GUIDE.md](AGENT-GUIDE.md) first; this reference is only for manual geometry, fabrication tuning and detailed checks.
Scope: one surface (extrude/revolve/patch/formfind/cage). Closed bodies only as a cage; joins and bottom-closing revolves unsupported. Overhangs and re-entrant forms allowed except formfind; check penalises self-crossings. Formfind: grid cells; `q_ratio` scales force densities by u (x) and v (y); free edges move in plan, so no overhangs. Cage: `box_m` or `torus_m` [ring R, tube r] size the control cage, not the limit body (body, in the reply).
Defaults the contract omits: `profile` conventional-2026, `replace` false, `edge_q_ratio` 1, `kind` sections, `out` latest, `offset` 0, `limit` 20. Names: lowercase, digits, hyphens, at most 40 characters.
Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.
`design_new`→`frame_set`→`panels_set`→`design_export`: status/score/accepted yes/no/three worst fixes; incomplete: stage_score. Edit one rule; low scores export.
`design_score`: checks/profiles; `design_describe`: rules/lists. Omit `design` if unique. New: `surface` or `spec` (surface, frame, panels inside; see DESIGN-DOC), never both; replace: `name`, `replace` true, `surface` or full `spec`; surface-only drops frame/panels. `keep` true reruns stored rules on a surface replace. Replacement stores only the supplied `brief` (inside `spec` or at top level); omission clears the old brief, including with `keep`.
`brief_set`: `brief` merges requirements, plans/builds/scores; `design` selects or creates. Default: only design, else new design-N. Returns dimensions/north, separate fabrication and architecture totals, changes [before,after], off-target asked/built and a tested try call or null, within 1,500 bytes. Fields, limits and examples: docs/BRIEF.md.
`catalog_find` by `kind`: sections/sheets/limits/profiles. m, z up; sections mm. Spacings: maxima. Patch/formfind ribs v, purlins u. `supports` (patch/formfind/cage only): low default (ends ≤0.05 m above sampled perimeter min); perimeter: boundary ends (a cage opening that reaches the ground joins the boundary, so its jambs and head are held too; low holds the ground only).
docs/DESIGN-DOC.md. Recipes (vault, shell, cone, free, two form-found, cage) are in docs/RECIPES.md: executable calls with their measured totals; replay in order. First four: judge/jobs.json. New/frame below bar; panels/score/export ≥0.8, limited_by null.
Cage operations apply in a fixed order: `extrude` (entries in list order), `remove`, `crease`. Cage recipes beyond the first: entrance, trunk, roof, region (RECIPES.md).
After an extrusion the sides of entry N are F.eN.k (k the edge): `design_describe` with `list` faces lists every id; `remove` and `crease` take them.
A tight bend or clash where two raised faces meet (vertices of six edges): extrude both as one region, one `extrude` entry with both ids in `faces`.
## Fabrication profiles
`catalog_find` profiles/limits; unverified.
|Profile|Shapes/panels|Radius/depth min (ratio)|Other|
|-|-|-|-|
|conventional-2026|Straight/arcs; flat/single; double: cold-bent/moulded|SHS/RHS 10, CHS 8, I 20|Catalogue only; no printed nodes|
|robotic-forming|Also splines; double: robotic|All families 3|Custom sections/printed nodes; radius 0.3 m|
Stock 12 m; edge 0.02 m/side; surface/support tolerance 0.005/0.05 m.
Free profiles (robotic build):
```json
{"profiles":{"conventional-2026":{"total":0.5221,"accepted":"no","limited_by":"member-shape-allowed","scope":"fabrication only; not a strength check"}}}
```
## Cladding processes
panels_set records a process on every panel: flat pieces flat, cylinders/cones cold-bent, doubles flat, cold-bent (outer-fibre strain, membrane |K|min(r^2/6,strip) + bending s kappa/2 over the panel, max 0.002), robotic or moulded (greedy shared moulds; conventional-2026 needs 2). Block rationalised: counts, fit, unformable, kink/divergence sampled and bounded (worst_*_bound_*).
Call time: 2 s + 0.05/panel + 0.05-1.4 s/mould (±20%; larger nets cost more); cage 0.2 s + 1.4 ms/panel + 1-3 ms/point + 1.5 us/panel^2 + 10 us/member^2 a scoring (design_score scores two profiles, one if already scored): 400 panels 8 s cold, 1,000 about 20 s; no panel cap; over 20 s refused: a re-run fix, or what sets the count.
## Read the scorecard
Weights: conventional-2026; C critical. Total = mean × (0.6 + 0.4 × weakest critical).
|Check id|Weight|Lowered by; fix|
|-|-:|-|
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
| divergence | 2 C | Seam gap; re-pose/closer |
| panel-formable | 3 C | Unformable; change process |
| panel-envelope | 3 C | Exceeds machine; split panel |
| cage-honest | 3 C | Record what design_new makes |
| cage-inputs | 2 | Refused inputs; stay in limits, one body |
| cage-curvature-flagged | 2 C | Report measured radii/vertices |
| cage-watertight | 3 C | Gap or missing face; panel every face |
Preliminary: beams/cantilevers; arches span/depth. No buckling/thrust/wind/combinations. A grid shell (patch/formfind, every beam row n/a) depends on moment-rigid rib-purlin crossings, which the schedule notes state.

Purlin and rib deflection use an interim margin: footed members are refused above 0.89 of the allowed deflection, pending an engineer's figure (preliminary).
## Rationalise a free form
Copy free's `spec` without `supports`, replace `surface`, `design_new` with new `name`, `frame_set` both CHS88.9x4.0, ribs 3 m, purlins 1.2 m.
```json
{"kind":"extrude","arch":{"span_m":6,"rise_m":2.4},"length_m":6}
```
|Stage|Member types|Panel types|Developable share|Steel kg/m2|Score|
|-|-:|-:|-:|-:|-:|
| Free recipe | 4 | 7 | 0 | 17.97 | 0.9787 |
| Replace surface only | 2 | 1 | 1 | 16.45 | 0.9995 |
| Widen ribs to 3 m | 2 | 1 | 1 | 12.26 | 0.9988 |
All pass. Free and both extrusions: all three preliminary checks 1. Free stands on its perimeter (`supports` perimeter); on corners alone the judge reads its arch ribs past their deflection limit and refuses it (0.7141). Final deflection: 2.6 mm against 12 mm.
Form: tool.arg: what; fix. judge/jobs.json cases:
|Case|Cause; remedy|
|-|-|
| rise-over-half-span |4 m rise on 6 m span; `rise_m` ≤3 m|
| unknown-section |Unknown steel; `catalog_find` sections|
| spacing-zero |Zero spacing; ribs 0.3-12 m|
| unknown-sheet |Unknown sheet; `catalog_find` sheets|
| export-escape |Path traversal; use `out` latest|
| unknown-design |No design; select/create|
| unknown-argument |Extra colour; remove key|
| patch-too-small |2x2 net; provide >=4x4 heights|
| unknown-profile |Use conventional-2026/robotic-forming|
| patch-all-identical |Coincident; spread out|
`design_export`: `format`, `out` (latest); workspace/designs/<id>/exports/<out>/; bytes/SHA-256.
| Format |Contents|
|-|-|
|json|design.json: geometry/rules/loads/spec; regenerable|
|schedule|members/panels/types/moulds.csv, parts.json, bending.csv and supported member-type NC1 blanks: quantities, geometry, forming, notice/identity|
|dxf|patterns.dxf and blanks.dxf: mm cuts; forming.csv: double sizes/radius; grids in json|
|svg|plan/elevation.svg; large drawings thin type labels|
Every format also writes preview.html: 3D, colours by type/problems; open after edits. Preview is not a format value.
Crown minimum 0.1 m (unverified). panel_support: seams lacking two carried edges. Oversize: shallower ring/profile. No DXF nesting/connections
