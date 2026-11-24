# Framespec recipes (optional)
Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.
Replay from an empty workspace. Results below are measured. Vault/shell/cone match judge/jobs.json; HAND-SHAPING retains the historical Free job. Guide: docs/AGENT-GUIDE.md.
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
### Free: 6 x 6 m double-curved patch, edges 1 m, crown about 3 m
```json
[["design_new",{"name":"free","profile":"robotic-forming","surface":{"kind":"patch","size_m":[6,6],"heights_m":[[1,1,1,1],[1,4.6,4.6,1],[1,4.6,4.6,1],[1,1,1,1]]}}],["frame_set",{"rib_section":"CHS88.9x4.0","rib_spacing_m":1.2,"purlin_section":"CHS88.9x4.0","purlin_spacing_m":1.2,"supports":"perimeter"}],["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],["design_score",{}],["design_export",{"format":"json"}],["design_export",{"format":"schedule","out":"pack"}]]
```
Totals: 0.2464, 0.5522, 0.9753, 0.9753, 0.9753, 0.9753. Frame: 16 members, 4 types, 891.60 kg. Panels: 72, 24 types.
Use no inferred floor brief. Patch `heights_m` are control points, not surface points. This 4 x 4 net gives 1 m edges and skin/frame crowns 3.025/2.962 m, within 2% of 3 m. For other heights: level boundary E and four interior H give skin crown C=E+9(H-E)/16 exactly, so H=E+16(C-E)/9. Frame spacing can miss the crown: check both. Tested E=1, H=4.56 gives 3.0025/2.9402 m; H=4.60 adds margin.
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
### Cage: 6 x 4 x 3 m box, open bottom
```json
{"kind":"cage","box_m":[6,4,3],"divisions":[3,2,1],"remove":["bottom-*"]}
```
Totals: 0.5567, 0.979, 0.979, 0.979.
Frame: 101 members, 12 types, 1679.80 kg. Panels: 144, 21 types. conventional-2026: 0.5467, not accepted (member-shape-allowed).
Use Free's first five calls with this surface, omit `supports`, ribs 3 m/purlins 1.5 m. Edge classes refine to fit sheets/skin; `panels_set` fills cells without T-junctions.
### Ring: dimensioned sculpture, about 8 m across and 2 m thick
```json
[["design_new",{"name":"ring","profile":"robotic-forming","surface":{"kind":"cage","torus_m":[3.5,1.5],"divisions":[8,4]}}],["frame_set",{"rib_section":"CHS88.9x4.0","rib_spacing_m":3,"purlin_section":"CHS88.9x4.0","purlin_spacing_m":1.5,"supports":"low"}],["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],["design_score",{}],["design_export",{"format":"json"}],["design_export",{"format":"schedule","out":"pack"}]]
```
Ring: 0.5498, 0.9764, 0.9764, 0.9764, 0.9764. Frame: 288 members, 11 types, 4361.41 kg. Panels: 576, 14 types. Skin/frame (body 8.121 x 8.121 x 2 m), within 2%: 288 members, 576 panels, 0.9764 accepted.
No spec.brief for a dimensioned sculpture: architecture is unscored; infer no floor/headroom. Use the brief path for explicit building requirements. `box_m` and `torus_m` size controls; body measures the limit body. Boxes fill box_m; toruses shrink. For diameter D/thickness T, use r=T/(2 x thickness factor), R=D/(2 x outer factor)-r from body.limit_over_cage; read body again. Wider spacings may not reduce cells set by sheet/skin tolerance.
### Entrance: 6 x 4 x 3 m cage, long-side entrance
Retain y0-1-2, the wall band above the two removed faces. Use low supports; a brief alone cannot cut a cage. Boundary opening: 2 x 2 m; steel reduces clear passage.
```json
[["design_new",{"name":"entrance","profile":"robotic-forming","surface":{"kind":"cage","box_m":[6,4,3],"divisions":[3,2,3],"remove":["bottom-*","y0-1-0","y0-1-1"]}}],["frame_set",{"rib_section":"CHS88.9x4.0","rib_spacing_m":3,"purlin_section":"CHS88.9x4.0","purlin_spacing_m":1.5,"supports":"low"}],["panels_set",{"sheet":"AL5005-3.0-1500x3000"}],["design_score",{}],["design_export",{"format":"json"}],["design_export",{"format":"schedule","out":"pack"}]]
```
Entrance: 0.5529, 0.9747, 0.9747, 0.9747, 0.9747. Frame: 183 members, 27 types, 2111.72 kg. Panels: 222, 42 types. The note records two joints under 60 degrees as nodes (the smallest 39.8 degrees); with y0-1-2 removed too the card reads 0.5215, limited by member-clearance (25.6 degrees), the note prescribes divisions [3,2,3] to [3,2,4] (that cage then reads 0.971 and is accepted).
### Branching, roof, region: use Cage's calls with these surfaces
```json
{"trunk":{"kind":"cage","box_m":[6,6,2.5],"divisions":[3,3,1],"remove":["bottom-*"],"extrude":[{"faces":["top-1-1"],"by_m":1.5,"scale":0.8},{"faces":["top-1-1"],"by_m":1.5,"scale":0.9},{"faces":["top-1-1.e2.0"],"by_m":1.5,"scale":0.8}]},"roof":{"kind":"cage","box_m":[6,4,3],"divisions":[3,2,1],"remove":["bottom-*"],"extrude":[{"faces":["top-*"],"by_m":1.2,"scale":0.5}],"crease":["top-*"]},"region":{"kind":"cage","box_m":[6,4,3],"divisions":[3,2,1],"remove":["bottom-*"],"extrude":[{"faces":["top-1-0","top-1-1"],"by_m":1.5,"scale":0.8}]}}
```
Trunk: 0.5454, 0.9639, 0.9639, 0.9639. Frame: 258 members, 87 types, 3488.38 kg. Panels: 480, 131 types. Entries apply in order. Sides of entry N are F.eN.k (k the edge; `design_describe` with `list` faces gives IDs). Raise twice before branching from top-1-1.e2.0; top-1-1.e1.0 runs along the plinth and fails clearance (frame 0.4854).
Roof: 0.5527, 0.9742, 0.9742, 0.9742. Frame: 165 members, 34 types, 2356.81 kg. Panels: 244, 45 types. `crease` hardens selected face edges: corners stay at 4.2 m (3.9 without), skin 78.05 m2 (76.91), panel types 45 (53); the same roof uncreased scores 0.9715.
Region: 0.5458, 0.965, 0.965, 0.965. Frame: 213 members, 60 types, 3182.59 kg. Panels: 486, 120 types. One entry raises both faces together; separate entries create two six-edge vertices (radius 0.034 m versus 0.664 m) and score 0.6951, limited by member-roll-radius.
