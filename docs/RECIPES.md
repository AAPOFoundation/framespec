# Framespec recipes
Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.
Executable: replay the calls in order from an empty workspace; each Totals line is the live result of the calls above it. Vault, shell, cone and free are judge/jobs.json. Guide: docs/AGENT-GUIDE.md.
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
### Cage: 6 x 4 x 3 m box, bottom open; Free's calls, ribs 3 m, purlins 1.5 m
```json
{"kind":"cage","box_m":[6,4,3],"divisions":[3,2,1],"remove":["bottom-*"]}
```
Totals: 0.5567, 0.979, 0.979, 0.979.
Frame: 101 members, 12 types, 1679.80 kg. Panels: 144, 21 types. conventional-2026: 0.5365, not accepted (member-shape-allowed).
Take Free's five calls, put this surface in its `design_new`, and set ribs 3 m and purlins 1.5 m in `frame_set`. The frame cuts each edge class of the cage into equal cells and `panels_set` puts one panel on each cell, so every panel edge has a neighbour or lies on the opening. A cell off the surface by more than 0.9 of the tolerance, or too big for the sheet, makes the frame refine its whole edge class; no cell is halved, which would leave a T-junction.
### Sizing a cage: body is the limit body
`box_m` and `torus_m` size the control cage; every reply gives body, the measured limit body, beside it. A box's body fills box_m ([6,4,3] is 6 x 4 x 3 m). A torus's is smaller: at divisions [8, 4] its tube is 0.667 x 2r thick and its outer diameter 0.81 to 0.83 x 2(R + r); at 3, 5, 8 and 12 tube divisions the thickness is 0.47, 0.77, 0.90 and 0.96 x 2r, so torus_m [3, 1] is a 6.62 x 1.33 m ring. For an outer diameter D and thickness T take r = T / (2 x thickness factor), then R = D / (2 x outer factor) - r (both in body.limit_over_cage), and read body again.
```json
{"kind":"cage","torus_m":[3.5,1.5],"divisions":[8,4]}
```
Ring 8 x 2 m (body 8.121 x 8.121 x 2 m), Free's calls, ribs 3 m, purlins 1.5 m: 288 members, 576 panels, 0.9764 accepted.
Call time limits a cage, not a panel count: 576 panels score in about 6 s, 1,000 in about 10 s on one profile and 20 s on two. A refusal names a spacing, sheet, divisions or size that was built again, or says that the surface tolerance and the sheet set the cell count (wider spacings then change nothing).
Pavilion 6 x 4 x 3 m, divisions [3, 2, 1], remove ["bottom-*", "y0-1-0"] (a 2 m entrance on a long side), same calls: 198 members, 612 panels, 0.534 below the bar, limited by member-clearance (the frame_set note names the members); ribs 6 m and purlins 3 m give the same 198 members. Removing all of y0-* clears it (0.975) and leaves no wall.
