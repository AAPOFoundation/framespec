---
name: framespec-design
description: Design curved buildings, pavilions, shells, vaults and canopies with Framespec MCP; steer a brief and export fabrication schedules.
---

# Framespec design

Extract the user's brief, call `brief_set`, read its reply, steer with changed fields, then `design_export`. It builds surface, frame and panels. Scope: one storey, one space, rectangular site.

Choose the path first:
- Requirements (use, floor area, headroom, openings, site, form words): `brief_set`, as below.
- Exact geometry (span, rise, length, radius, edge heights, supports, form-finding, a control cage) or a named fabrication profile: do not call `brief_set`. Use `design_new` with that surface and profile, then `frame_set`, `panels_set`; read the score, change one rule at a time, then `design_export` `{"format":"json"}`. Follow the server instructions for surface kinds and cage sizes. A soft, rounded, closed-looking body is a control cage (hand path). Profile: double-curved skins (free-form, form-found, cage) need `robotic-forming`; single-curved vaults and shells use `conventional-2026`; set it in `design_new`.

## Sentence to brief

Send only stated requirements in `brief`; the server does not parse prose. Omit unstated fields: defaults apply, and guessed fields change the brief. Opening ids are `door`, `window`, `skylight` (`door-2` for a second). Keep one design: steer it with `brief_set`; export once both totals are accepted. Lengths: m; area: m2; bearings: degrees. Convert user units; z is up.

| Field | Extract from the sentence |
|---|---|
| use | studio, room, workshop, pavilion, shelter, kiosk, other |
| Common uses | shed, store, carport → shelter; canopy, gazebo, kiosk-like cover → pavilion; office, bedroom, meditation room → room; garage, workroom → workshop; studio, atelier → studio |
| area_m2, headroom_m, height_max_m | Usable floor area, clear height to skin, overall height cap |
| form | Only form words the sentence says: barrel/arched → vault; curved shell/haunched → shell; cupola/hemisphere → dome; organic/double-curved → free; box, lantern, ring; low/tall. A feature adds its own word only: “a roof lantern” is ["lantern"], which builds its own body; never add box unless the sentence says box |
| openings | Entries with id, kind (door/window/skylight), side (n/e/s/w/top), stated width_m, height_m, sill_m; top is for skylights |
| site | size_m: the two sides as spoken; their order means no direction. long_axis only when the sentence says which way the long side runs |
| axis, north_deg | Only when the sentence orients the building itself; a site, plot or door direction never implies axis. north_deg: bearing of +y from north |

Unstated headroom defaults to 2.4 m (studio/room/workshop/other), 2.1 m (pavilion/shelter/kiosk). Default openings: door 0.9 × 2.1 m, sill 0; window 1.2 × 1.2 m, sill 0.9; skylight 0.6 × 0.6 m. Site long_axis defaults to any; north is chosen to fit, otherwise 0. Area, height cap, site, axis and form have no defaults. Planner supplies sections, spacings, sheet and fabrication profile; edits retain stored rules. Defaults are unverified assumptions, not added to the stored brief. Use is unscored; unknown form words are refused. Headroom does not deduct steel depth; vault ends stay open.

Example: “A 25 m2 vaulted reading room with 2.2 m headroom, door facing east.” Call `brief_set` with:
```json
{"design":"reading","brief":{"use":"room","area_m2":25,"headroom_m":2.2,"form":["vault"],"openings":[{"id":"door","kind":"door","side":"e"}]}}
```
Not stated, so omitted: “A 12 m2 arched bike store on a 4 by 6 m yard whose long side runs east-west” → site {"size_m":[4,6],"long_axis":"ew"}, form ["vault"], no axis; “a 7 by 5 m plot” → site {"size_m":[7,5]}, no long_axis.

`design` selects or creates a name; omit if unique or empty (new design-N).

## Read and steer

When both totals are accepted and next is design_export, export now. brief_set already built the form, frame and panels; rebuilding with design_new, frame_set or panels_set replaces those choices.

For a design with a stored brief, require both score (fabrication) and architecture: total, accepted (yes/no), limited_by. For pure geometry without a brief, report fabrication and state that architectural requirements were not scored. For exact geometry or a named profile combined with architectural requirements, retain those requirements in design_new spec.brief. Check built dimensions/north and fields: off-target entries give asked versus built. changes reports [before,after]. `try` is a tested {tool,arguments} call that improved a limiting row; send it if consistent with the user's brief, then read both totals again. Null does not prove acceptance. `design_score` gives detailed rows/fixes.

Each steering sentence sends only changed fields to `brief_set`, then, once both totals are accepted, `design_export` `{"format":"json"}` to record the steered design:

- “Give it 0.3 m more headroom” (2.2 → 2.5):
```json
{"brief":{"headroom_m":2.5}}
```
- “Put the door on the south side”:
```json
{"brief":{"openings":[{"id":"door","side":"s"}]}}
```
- “Make it 10 % bigger” (25 → 27.5):
```json
{"brief":{"area_m2":27.5}}
```
Keep the stored site; a brief may have none, so obtain the plot dimensions if unstated. For growth use 1.2 × asked area, or measured usable area if unasked. Openings merge by id, site by key; form replaces; null clears. Other requirements persist. A refusal names the field and remedy.

## Export

Call `design_export` with `{"format":"json"}` (the design document) and stop. Export `{"format":"schedule"}` and `{"format":"dxf"}` (the fabricator pack) only when the user asks for it.
Formats: json = regenerable design.json; schedule = CSV schedules plus fabricator parts.json, bending.csv and supported member-type NC1 blanks; dxf = patterns.dxf, blanks.dxf; forming.csv for double curvature; svg = plan/elevation. For the fabricator pack, export schedule and dxf to the same out (default latest). Every format adds preview.html; return file paths/bytes/hashes. Low scores can export; report applicable totals honestly.

Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.

Open the live 3D view at http://127.0.0.1:4420 to inspect the building after edits. If the viewer is unavailable, use the exported preview.html.
