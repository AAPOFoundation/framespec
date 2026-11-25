# Design document reference

Variant A writes a complete design.json independently. The scorer reads this document directly; it does not generate missing geometry from spec. Run `node judge/check-run.mjs --suite design --input design.json --profile all` from the repository root to inspect it. This reference defines data, not a generation algorithm.

Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.

## Conventions and root fields

All numbers must be finite JSON numbers. Point3 means [x,y,z] in metres with z up; Point2 means [x,z] in metres. Counts, parameters, weights and scores are dimensionless. A question mark below marks an optional field. Use unique member ids and unique panel ids; references must match those ids.

| Field | Type, unit and meaning |
|---|---|
| framespec | Integer literal 1, format version. |
| id | String, document identifier; tool ids start with a lowercase letter and contain lowercase letters, digits or hyphens, at most 40 characters. |
| units | Object exactly {"length":"m","section":"mm","mass":"kg","force":"kN"}. |
| region | String; current catalogue region is AU. |
| profile? | String fabrication-profile id; conventional-2026 is the default. CLI profile selection controls scoring. |
| spec? | Object with id, profile, surface, optional frame and panels rules. This is the regenerable input, not a substitute for members and panels. |
| spec_hash? | String, first 16 hexadecimal characters of SHA-256 of canonical spec excluding id; canonical objects have recursively sorted keys, arrays retain order. Omit when no spec is supplied. |
| brief? | Optional stated requirements: use, area_m2, headroom_m, height_max_m, form, openings, site, axis and north_deg. Defaults are not inserted. Full fields and limits: [BRIEF.md](BRIEF.md). |
| brief_measured? | Recomputed skin measurements: north_deg, footprint_m2, usable_m2, headroom_share, plan_m {ew,ns}, height_m, lowest_m, axis, site_overrun_m, openings, form, form_values and proportions. Lengths: mm precision; areas: 0.01 m2; shares: 0.001. |
| surface | One surface object from the variants below. |
| frame | Object with rules, members array and supports array. |
| panels | Object with sheet, joint_m, optional max_width_m/max_length_m and items array. |
| connections | Array of connection objects; unresolved joints remain visible in the score. |
| loads | Object with preliminary: true, roof_live_kpa and cladding_dead_kpa (numbers in kPa); no inferred wind or load combinations. |
| notice | String, exactly the notice sentence above. |

In spec, frame holds rib_section and purlin_section (catalogue names), rib_spacing_m and purlin_spacing_m (positive upper bounds in m), and optional supports (low or perimeter for patches, default low). Spec panels holds sheet and optional joint_m (default 0.01 m), max_width_m and max_length_m (m; defaults to usable sheet sizes). Surface shorthands belong to tool input: arch with span_m/rise_m and optional haunch_radius_m for extrude; size_m plus heights_m for patch. Supply the expanded profile or control in a stand-alone scored document.

Generated specs also retain brief and the chosen north_deg when a brief is present, so existing edit tools and spec recreation preserve requirements and placement. Both contribute to spec_hash. A document without a brief uses the original byte-identical generation and hashing path. brief_measured is derived on build, never stored as a claim in spec. Model +y has compass bearing north_deg clockwise from north; a supplied brief.north_deg controls every compass measure. Headroom is measured to the skin without subtracting frame depth. Brief designs carry separate fabrication and architecture totals; field reports show how the measured skin meets the stated requirements.

## Surface

| Variant or field | Type, unit and meaning |
|---|---|
| kind | String: extrude, revolve, patch or formfind. |
| extrude.length_m | Positive number, m; extrusion along +y from y = 0 m. |
| extrude.profile | Curve profile in the x-z plane at y = 0 m. |
| revolve.sweep_deg | Number, degrees, greater than 0 and at most 360; 360 is a full turn. Tool input defaults to 360 degrees. |
| revolve.profile | Curve profile where x is nonnegative radius from the vertical z axis. Sweep starts at +x and turns toward +y. |
| profile.start | Point2, first point. |
| profile.segments | Nonempty array of segments, in traversal order. |
| segment.to | Point2, endpoint; start is the previous endpoint or profile.start. Distinct endpoints are required. |
| segment.radius_m? | Positive number, m; a circular minor arc (including a semicircle). Omit for a straight segment. Radius must be at least half the chord. |
| segment.bulge? | left or right, required for arcs: bulge side looking from start toward to in the x-z plane, x right and z up. |
| patch.control | Rectangular array, at least 4 × 4 and at most 64 × 64; control[i][j] is [x,y,z] or [x,y,z,w]. w is a positive rational weight, default 1. i advances u, j advances v. The net must span positive area. |
| formfind inputs | plan.size_m: [X,Y] positive m; grid: [nu,nv] integer cell counts 2–61; supports: edges (u0/u1/v0/v1) and corners (u0v0/u1v0/u0v1/u1v1), both arrays, at least three supported nodes that are not all collinear in plan (one edge alone, or two corners, is refused, since the net then collapses onto a line; use two opposite edges, an edge plus a corner off it, or three corners); q_ratio: positive [qu,qv]; edge_q_ratio: positive, default 1; rise_m and load_kpa: positive. Inputs are retained unchanged in spec and surface. |
| formfind output | control: fitted bicubic patch net; fit_deviation_m: maximum net-node distance to fitted surface, m; q_scale: common density multiplier; max_equilibrium_residual_kn: maximum free-node residual, kN. Downstream geometry uses control as a patch. |

Formfind starts at [iX/nu,jY/nv,0], fixes supported nodes there and solves x, y and z. Loads use the starting grid's tributary plan areas. Free edges move in plan; these forms cannot have overhanging free edges. Densities scale together to make the net's maximum z equal rise_m. The patch is refined (4, 8, 10, 12, 16, 20, 24, 32, 40, 48 control points a side, then one per net node) until it lies within the profile's surface tolerance both at every net node and between nodes, measured against the bicubic surface that interpolates the net; at one control point per node the two coincide, and a fit still beyond tolerance there is refused. fit_deviation_m is the true closest-point distance, including nodes whose nearest surface point lies on the patch boundary. Root measurements (returned by edit/export tools and paged by design_describe with limit and no list) include plan_size_m, bounds_m, rise_m, lowest_point_m, highest_point_m, min_radius_m, free_edge_sag_m and fit_deviation_m. Patch height extrema are refined; curvature and vertical edge sag relative to the endpoint chord are sampled, with the sampling rule and singular_samples reported.

Reply diagnostics: design_describe with limit and no list returns rows of {field, value}; follow next_offset with offset to finish. Measurements and architecture are whole records; checks and notes each occupy one row. This retains full precision, all weighted checks and full cage samples. Cage creation shows one tightest location; summaries show short measurements. Panels preview one pattern; list types pages every pattern. Ordinary replies show a compact view; design_score reports the current profile at the top level and other profiles in profiles.

Surface parameters u and v range from 0 to 1. For extrude, u follows cumulative profile length and v follows extrusion length; for revolve, u follows profile length and v follows sweep angle. A patch is a tensor-product rational cubic B-spline with clamped uniform knots: each end knot has multiplicity four, and for n control points the interior knots are j/(n−3), j = 1 through n−4. Control points generally are not interpolation points. Normals use the exterior orientation; a vertical patch retains its parameter-defined orientation.

## Frame and connections

| Field | Type, unit and meaning |
|---|---|
| frame.rules | Object with rib_spacing_m and purlin_spacing_m, numbers in m recording used spacings. Optional rib_section/purlin_section strings identify the chosen sections. |
| frame.supports | Array of {at: Point3}; declared ground/support contact locations for connectivity, not foundation design. |
| member.id, role, section | Strings: unique mark, role (rib, purlin, rafter or ring in generated documents), catalogue section name. The judge checks beam stretches of any role and arch span/depth; the product structure report covers non-arc purlins only. |
| member.shape | straight, arc or spline. |
| member.start, end | Point3 endpoints, in traversal order. |
| member.mid | Point3 on an arc between start and end, required for arc. The three points must be noncollinear; mid selects the circle and travel direction; it is not the circle centre or chord midpoint. |
| member.path | Ordered Point3 array for spline, including both endpoints and enough samples to describe the path. The scorer measures its polyline, not a spline fitted through these points. |
| member.radius_m | Positive number in m for arc; declared radius; the judge measures radius from start/mid/end instead. |
| member.length_m, mass_kg | Positive numbers in m and kg, measured centreline length and length times section mass per metre. |
| member.approval? | String engineer, required for spline or non-catalogue members; flags required engineer review, never completed sign-off. |
| member.custom? | Section object for a non-catalogue section: family, dimensions below, fy_mpa (MPa), source (string), verified (boolean, false until checked). |
| custom dimensions | SHS/RHS: b_mm, d_mm, t_mm, optional r_out_mm; CHS: od_mm, t_mm; I: d_mm, bf_mm, tf_mm, tw_mm. All positive mm dimensions; walls must leave a positive interior. |
| connection | Object with id (string), members (array of member-id strings), at (Point3), type (string, unresolved in MVP), optional approval: engineer for required review; optional node: {angle_deg, zone_m}, written by a frame of any surface kind where two of the connection's members leave the point under 60 degrees apart (angle_deg the smallest pair angle to 0.1 degree, zone_m the largest pair zone in m, rounded up to the millimetre: the length from the point over which the members are coped into one another or into a node piece; members are not trimmed and the joint stays unresolved). |

Member claims are remeasured by the judge; types use section, shape, measured length and radius rounded to mm. Support connectivity is not a strength or stability assessment. Stock-length splitting, crown-ring arrangements and supports must be represented in geometry when present.

## Panels

| Field | Type, unit and meaning |
|---|---|
| panels.sheet | String matching data/cladding sheet name. |
| panels.joint_m | Number in m; joint gap deducted once from each nominal pattern dimension, normally 0.01 m. |
| panels.max_width_m?, max_length_m? | Positive numbers in m; optional panel rule bounds, not substitutes for per-panel geometry. |
| panel.id, type | Strings; unique panel mark and repeated-pattern group label (generated labels T1, T2, … in first-appearance order). |
| panel.kind | flat, cylinder, cone or double. Cylinder/cone are the single curvature class. |
| panel.corners | Four Point3 values, required for flat/cylinder/cone, in the order described below. |
| panel.arc_mid | Point3 in m, required for every cylinder panel on a patch (including formfind): midpoint at half arc length of the curved edge from corner 0 to corner 1. The circle through corner 0, arc_mid and corner 1 has radius radius_m; the opposite edge is the same arc translated along the rulings. |
| panel.radius_m | Positive number in m, required for cylinder. |
| panel.sector | Cone pattern object: inner_radius_m, outer_radius_m (m), angle_deg (degrees). The outer radius exceeds the inner radius. |
| panel.grid | For double: 5 × 5 Point3 samples of the surface patch, rows advancing u, columns v. |
| panel.uv | Four dimensionless numbers [u0,v0,u1,v1], with 0 ≤ u0 < u1 ≤ 1 and 0 ≤ v0 < v1 ≤ 1; required on every patch panel, including flat ones. |
| panel.developed | Object with width_m and length_m, positive m dimensions of the cut-pattern bounding box; rectangular patterns deduct joint_m once per dimension, cone sectors inset edges before measuring. Either dimension order is valid. For double, these bound forming dimensions, not a developable flat pattern. |
| panel.area_m2 | Positive number in m², nominal area from joint centre to joint centre; no joint deduction. |
| panel.process? | Panels, when rationalised: flat, cold-bent, moulded or robotic, the process that forms the panel; flat pieces (flat), cylinders and cones (cold-bent) carry no grid and are judged from their corners; judge/RATIONALISE-CONTRACT.md is the full contract. |
| panel.mould? | Mould id, or null; panels formed on one mould share its id. |
| panel.pose? | 3 × 4 rigid transform [R\|t] (rows [r11,r12,r13,tx] …; world = R x + t, R orthonormal, determinant +1) placing the mould's shape; present when mould is set. |
| panels.moulds? | Array (empty when none) of {id, shape: {kind: patch, control} (bicubic, at least 4 × 4, in the mould's own frame), tolerance_m (m)}. |

Corners 0→1 and 3→2 run across curvature (cylinder arcs or cone rings); 1→2 and 0→3 are the straight rulings. On patches, corners 0,1,2,3 normally correspond to (u0,v0), (u1,v0), (u1,v1), (u0,v1); for cylinders curved along v, they correspond to (u0,v0), (u0,v1), (u1,v1), (u1,v0), preserving the curved-edge convention. Grid[i][j] corresponds to (u0+i(u1−u0)/4, v0+j(v1−v0)/4). These orders are measurement conventions, not interchangeable winding choices.
Cone sectors describe the untrimmed annular-sector pattern; vertical revolved segments produce cylinder panels with ring edges. The scorer also reads legacy cone pieces with equal ring radii as cylindrical strips. Flat crown caps carry disc: {radius_m, centre, sweep_deg}; centre is a Point3, radius is in m and sweep in degrees; corners are the joint-centre square round the disc and developed deducts joint_m once per dimension, as for any rectangular pattern. Repeated sizes alone do not establish identical curvature; inspect radius/sector/grid as well as type labels.
Generated cone developed dimensions use the bounding box of an inset sector. Radial edges are offset in parallel by half the joint; circular edges are inset radially by half the joint.

Rationalisation (generated documents; the scorer reads the fields above when present): a flat piece is recorded flat and a cylinder or cone cold-bent, with no grid, judged from its corners (a cold bend by the bending strain s / 2R of the sheet's thickness s at its tightest radius R against the cold-bend strain limit, 0.002 as a placeholder, so R of 0.75 m for 3 mm sheet). Every double panel is classified by the first offered process it suits: flat (within the surface tolerance of its best-fit plane), cold-bent (membrane strain |K| r² / 6 within the cold-bend limit), then robotic where the profile offers it, otherwise moulded. On a patch every panel carries its `uv` rectangle, and each bay is cut on its own strip count: a neighbouring bay with a different count leaves a T-junction, which the judge measures stretch by stretch against the panel that faces it, and every interior border stretch faces a neighbour (no hole or gap). Where a fabricated panel is its own grid (a robotic or cold-bent double panel), the judge takes the nearest grid node as its fabricated point, so a T-junction between two such panels of different grid spacing can read as a gap of up to a node spacing; the divergence row then scores below 1 on such a layout although each panel lies within its tolerance of the surface. A double panel's grid is the surface sampled 5 × 5 at its `uv` rectangle, uniformly in parameter. Moulded panels are put on moulds by greedy weighted set cover over those 5 × 5 samples (every point within the mould fit of a rigid placement, costs (1 + 0.1 n) / n, ties by panel id), each mould a non-rational bicubic net fitted to the surface over its first panel's parameter rectangle widened by a tenth, in that panel's tangent frame; the judge allows that count plus one mould or a tenth, whichever is more. conventional-2026 offers flat, cold-bent and moulded, and moulded panels need a family of two; robotic-forming adds robotic. Every limit is read from the profile's own `rationalise` block (data/profiles/<id>.json), which repeats judge/thresholds.json; all are unverified placeholders, and the surface tolerance stays 5 mm.

## Catalogue and provenance

Steel dimensions live in data/catalog/au-shs.json, au-rhs.json and au-chs.json; aluminium sheets in data/cladding/au-aluminium.json; base parameters in data/limits.json; profile overrides in data/profiles/conventional-2026.json and robotic-forming.json. Profile rules cover catalogue-only sections, member shapes, panel classes and printed nodes; weights and not_critical change scoring. All profile limits are unverified parameters. Respect source and verified on each datum; checked values also name checked_by and checked_on. Derived section properties are computed from dimensions, not stored as catalogue facts.
Generated exports additionally include notes (string array), frame.layout (stations, bay counts and crown geometry), frame.counts (rib/rafter/purlin-line counts) and structure (preliminary flag, scope note and purlin figures). These are reporting metadata; variant A need not supply them. Spec and spec_hash are optional for independent documents because the scorer measures their explicit geometry. The schedule export includes parts.json: one record per member piece and panel, local geometry in mm with placement in m, material provenance, operations, unresolved joints, assembly order and preliminary mass totals; bending.csv gives curved type offsets every 250 mm along the endpoint chord (plus endpoints), referencing each part's frame and bend plane, with a second transverse offset for spatial bends and separate tables for differing free paths sharing a type mark; `<type-mark>.nc1` (a flat filename sanitised to letters, digits, dot, underscore and hyphen) gives DSTV blanks and end cuts from the manifest (SHS/RHS: M, CHS: RO, I: I; saw deviations are 90 minus manifest end angles), with no holes, and any unmapped section or unspecified steel grade is listed in bending.csv's nc1_omitted metadata. The design_export reply groups NC1 files as one folder-relative `*.nc1` path with count, total bytes and sha256 of their raw contents concatenated without separators in ascending lexicographic filename order; other file entries are unchanged. The dxf export adds blanks.dxf: closed LWPOLYLINE blocks in mm from parts.json cut blanks, type marks and cut areas in mm², one marked INSERT per developable panel in a spaced row, and TEXT notes naming unresolved double-curved panel marks; patterns.dxf is unchanged.

Every JSON export includes `joint_stiffness_requirement`: "Moment-resisting joints are assumed throughout; pinned or bolted joints have not been checked; a licensed structural engineer must confirm the joint design." The same statement appears beside the preliminary/not-certified notice in member schedule metadata. This unconditional export assumption does not change the design score, totals or acceptance.

## Complete vault fragment

This contains the first two ribs (four arc pieces), two purlins and two panels of the 6 m span, 2.4 m rise, 9 m long vault, rounded to six decimal places in the stated units. It scores 0.5120 under conventional-2026 at the initial bar 0.8, limited by panel-coverage; it deliberately represents only part of the roof. It is a complete JSON document, not a complete building.

```json
{
  "framespec":1,
  "id":"vault-fragment",
  "profile":"conventional-2026",
  "units":{"length":"m","section":"mm","mass":"kg","force":"kN"},
  "region":"AU",
  "surface":{"kind":"extrude","profile":{"start":[-3,0],"segments":[{"to":[3,0],"radius_m":3.075,"bulge":"left"}]},"length_m":9},
  "frame":{"rules":{"rib_spacing_m":3,"purlin_spacing_m":1.185616},
    "supports":[{"at":[-3,0,0]},{"at":[3,0,0]},{"at":[-3,3,0]},{"at":[3,3,0]}],
    "members":[
      {"id":"rib-1-1","role":"rib","section":"SHS100x100x5.0","length_m":4.149657,"mass_kg":59.095886,"shape":"arc","start":[-3,0,0],"mid":[-1.920937,0,1.726172],"end":[0,0,2.4],"radius_m":3.075},
      {"id":"rib-1-2","role":"rib","section":"SHS100x100x5.0","length_m":4.149657,"mass_kg":59.095886,"shape":"arc","start":[0,0,2.4],"mid":[1.920937,0,1.726172],"end":[3,0,0],"radius_m":3.075},
      {"id":"rib-2-1","role":"rib","section":"SHS100x100x5.0","length_m":4.149657,"mass_kg":59.095886,"shape":"arc","start":[-3,3,0],"mid":[-1.920937,3,1.726172],"end":[0,3,2.4],"radius_m":3.075},
      {"id":"rib-2-2","role":"rib","section":"SHS100x100x5.0","length_m":4.149657,"mass_kg":59.095886,"shape":"arc","start":[0,3,2.4],"mid":[1.920937,3,1.726172],"end":[3,3,0],"radius_m":3.075},
      {"id":"purlin-1-1","role":"purlin","section":"SHS75x75x4.0","length_m":3,"mass_kg":25.459008,"shape":"straight","start":[-3,0,0],"end":[-3,3,0]},
      {"id":"purlin-1-2","role":"purlin","section":"SHS75x75x4.0","length_m":3,"mass_kg":25.459008,"shape":"straight","start":[-3,3,0],"end":[-3,6,0]}
    ]},
  "panels":{"sheet":"AL5005-3.0-1500x3000","joint_m":0.01,"items":[
    {"id":"P1","type":"T1","kind":"cylinder","radius_m":3.075,"corners":[[-3,0,0],[-2.5259,0,1.078697],[-2.5259,1.5,1.078697],[-3,1.5,0]],"developed":{"width_m":1.175616,"length_m":1.49},"area_m2":1.778424},
    {"id":"P2","type":"T1","kind":"cylinder","radius_m":3.075,"corners":[[-3,1.5,0],[-2.5259,1.5,1.078697],[-2.5259,3,1.078697],[-3,3,0]],"developed":{"width_m":1.175616,"length_m":1.49},"area_m2":1.778424}
  ]},
  "connections":[{"id":"connection-1","members":["rib-1-1","rib-1-2"],"at":[0,0,2.4],"type":"unresolved"},{"id":"connection-2","members":["rib-2-1","rib-2-2"],"at":[0,3,2.4],"type":"unresolved"},{"id":"connection-5","members":["purlin-1-1","rib-1-1"],"at":[-3,0,0],"type":"unresolved"},{"id":"connection-6","members":["purlin-1-1","rib-2-1"],"at":[-3,3,0],"type":"unresolved"},{"id":"connection-7","members":["purlin-1-1","purlin-1-2"],"at":[-3,3,0],"type":"unresolved"},{"id":"connection-8","members":["rib-2-1","purlin-1-2"],"at":[-3,3,0],"type":"unresolved"}],
  "loads":{"preliminary":true,"roof_live_kpa":0.25,"cladding_dead_kpa":0.079461},
  "notice":"Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction."
 }
```

Revolve tool responses and generated documents include crown_summary: asked_height_m, built_height_m, highest_after_cut_m (z), highest_after_cut_point_m ([radius,z]), omitted_area_m2 and arcs (segment number, concave/convex towards the radial exterior). Before framing or panelling, built fields are null. The crown rule measures only the omitted skin, between the crown ring and the axis end it closes; the rest of the profile (a vase base, an hourglass neck) is built and not measured. The cap is refused when that skin departs from the flat cap by more than the allowance: the profile surface tolerance, plus the sagitta R - sqrt(R^2 - r^2) when the omitted skin is one circular arc (or arcs of one radius) whose centre lies within 2.5 times the surface tolerance (12.5 mm at 5 mm) of the axis and the ring slope asin(r/R) is at most 15 degrees (an unverified placeholder). A spire, chimney, spike, gothic or dimpled crown gets the tolerance alone. The refusal reports the departure, the allowance and the reason, and names the remedies: lower the crown, a smaller purlin_section (smaller ring) or ending the profile at the ring. For an arc whose centre is too far off the axis it gives the arc's number, its centre offset and the radius that centres it: for an arc from a point at radius r to the axis end, rise h above or below it, radius_m = (r^2 + h^2) / (2h), and for any arc the radius of the axis-centred circle through its two ends (a bulge on the other side is named when the arc needs it). Rafters that meet at a ring must also leave their own section width between centres at the smallest ring. Once a sheet is chosen (the crown ring is then final) panels_set, or a spec that carries panels, refuses a closer crowd and names rib_spacing_m, rib_section and purlin_section.

A revolve closes on the axis only at its top: design_new refuses a profile whose ends both lie on the axis (a closed body) and one whose axis end is lower than its other end (a bowl or funnel tip), and names the fix. Design creation limits measured span to 0.5–60 m and rise to 0.1–30 m (zero rise is allowed for flat surfaces); extrusion length is 0.5–200 m. Swept bounds include arc extrema; patch limits use the control hull, and formfind checks its input plan and rise before solving. Generation budgets are 20,000 stock members, 100,000 connection pairs, 50,000 panels and 100,000 candidate panels, with a patch work estimate of 200,000 samples that bounds the frame's member count; panelling and framing may each spend 5 s of core time, counted as 5,000,000 weighted samples at the measured floor of 1,000,000 per second (a patch sample is weighted by max(1, control-point count/16)). The judge scores every result before a call returns, at about 2.5 s plus 0.046 s per patch or form-found panel and 0.002 s per ruled panel, so a call is refused above an estimated 20 s: more than 380 patch or 8,750 ruled panels. panels_set reports a rationalised block as counts, fit, unformable, and the kink and divergence sampled with the bound each row scores (worst_*_bound_*). A form-found net costs the judge time that grows with the grid and with the control net the grid is fitted to (8, 10, 12, 16 ... controls a side), about 0.5 s + 0.000272 s x (nu x nv)^1.4 x (controls / 64)^0.7 for the first design_new or frame_set on a net (an 8 x 8 net: 61 x 61 36 s, 50 x 50 18 s, 40 x 40 8 s; a 16 x 16 net: 30 x 30 14 s, 40 x 40 21 s, 48 x 48 31 s; measured to within a factor of 0.75 to 1.25 for most grids), so design_new refuses a grid estimated above 20 s on the least net (about 3,150 cells) before solving, and a grid whose fitted net brings the estimate above 20 s after the fit and before the scoring, naming a coarser grid. On nets above 8 x 8 a patch or form-found panel costs 0.05 s x (controls / 64)^0.5 and a mould (0.05 + 0.002 x controls) s x (controls / 64)^0.8 (a 16 x 16 net: 0.1 s a panel). A refusal searches for a remedy within about 3 s of core time (about 500 panels built) and says when it stopped there. The refusal gives the estimate and the panel size that brings it under; the constants and their measurements are in src/budget.ts. For patch and formfind surfaces frame_set also trial-panels the largest sheet and refuses at once when no sheet can panel the surface inside the panel budget (a 60 x 60 m plan, or rise 30 m on a 6 m plan), instead of scoring a frame that panels_set would then refuse; frame scoring time grows with the member count and path length (13 members 2.2 s, 61 members 19 s, 452 members 39 s measured) and is not bounded by these budgets.

design_new takes `surface` alone, or `spec` alone, never both: a spec holds its own surface, so a call that sends both is refused and the refusal shows the call to resend, the same keys without the top-level surface. One call that builds the frame and the panels too (the guide's vault; the design is accepted at 0.9996):
```json
{"name":"vault-one","spec":{"surface":{"kind":"extrude","arch":{"span_m":6,"rise_m":2.4},"length_m":9},"frame":{"rib_section":"SHS100x100x5.0","rib_spacing_m":3,"purlin_section":"SHS75x75x4.0","purlin_spacing_m":1.2},"panels":{"sheet":"AL5005-3.0-1500x3000"}}}
```
