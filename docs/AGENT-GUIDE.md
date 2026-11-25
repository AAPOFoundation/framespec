# Framespec agent guide

Extract the brief, call `brief_set`, read, steer changed fields, then `design_export`. This builds surface, frame and panels; no catalogue calls. One storey/space, rectangular site.

## Sentence to brief

Stated fields only. L: metres or `{ft:n,in:n}`; area: m2 or `{ft2:n}`, `{rect:[L,L]}`, `{diameter:L}`. Server converts; bearings in degrees; z up.

| Field | Extract from the sentence |
|---|---|
| use | studio, room, workshop, pavilion, shelter, kiosk, other |
| area_m2, headroom_m, height_max_m | Usable floor area, clear height to skin, overall height cap |
| form | Up to three words: barrel/arched → vault; curved shell/haunched → shell; cupola/hemisphere → dome; organic/double-curved → free; box, lantern, ring; low/tall modifiers |
| openings | Entries with id, kind (door/window/skylight), side (n/e/s/w/top), stated width_m, height_m, sill_m; top is for skylights |
| site | size_m: [a,b]; long_axis: ns/ew/any for the site's longer side |
| axis, north_deg | Building's longer plan axis ns/ew; bearing of model +y clockwise from north |

Unstated headroom: 2.1 m for pavilion/shelter/kiosk, otherwise 2.4 m. With height_max_m: max(1.8, min(default, height_max_m − 0.30)) m; round subtraction to 10 decimal places. Room capped at 2.45 m: 2.15 m. Stated headroom is unchanged. Default openings: door 0.9 × 2.1 m, sill 0; window 1.2 × 1.2 m, sill 0.9; skylight 0.6 × 0.6 m. Site long_axis defaults to any; north is chosen to fit, otherwise 0. Area, height cap, site, axis and form have no defaults. Planner supplies sections, spacings, sheet and profile; edits retain rules. Defaults are unverified, unstored assumptions. Use is unscored; unknown forms are refused. Headroom does not deduct steel depth; vault ends stay open. Limits: [BRIEF.md](BRIEF.md).

B01: “A 40 m2 garden studio with 2.4 m headroom, barrel-vaulted, entrance facing north.” Call `brief_set` with:
```json
{"design":"studio","brief":{"use":"studio","area_m2":40,"headroom_m":2.4,"form":["vault"],"openings":[{"id":"door","kind":"door","side":"n"}]}}
```
New building: always pass a new, unused `design` name. For a steer, omit `design` only if one design exists; otherwise select it.

## Read and steer

Read both score (fabrication) and architecture: total, accepted (yes/no), limited_by. Acceptance on one does not establish the other. Check built dimensions/north and fields: off-target entries give asked versus built. changes reports [before,after]. `try` is a tested {tool,arguments} call that improved a limiting row; send it if consistent with the user's brief, then read both totals again. Null means no tested improvement or no limiting row, not necessarily acceptance. Use `design_score` only when detailed rows/fixes are needed.

Each steering sentence sends only changed fields to `brief_set`:

- “Make it 0.4 m taller inside” (2.4 → 2.8):
```json
{"brief":{"headroom_m":2.8}}
```
- “Move the door to the west”:
```json
{"brief":{"openings":[{"id":"door","side":"w"}]}}
```
- “Make it 20 % larger and stay on the site” (40 → 48):
```json
{"brief":{"area_m2":48}}
```
Keep the stored site; B01 alone has none, so obtain the plot dimensions if unstated. For growth use 1.2 × asked area, or measured usable area if unasked. Openings merge by id, site by key; form replaces; null clears. Other requirements persist. Read changes and both totals after each edit; a refusal names the field and remedy.

## Export

Call `design_export` with:
```json
{"format":"schedule"}
```
Formats: json = regenerable design.json; schedule = CSV schedules plus fabricator parts.json, bending.csv and supported member-type NC1 blanks; dxf = patterns.dxf, blanks.dxf; forming.csv for double curvature; svg = plan/elevation. For the fabricator pack, export schedule and dxf to the same out (default latest). Every format adds preview.html; return file paths/bytes/hashes. Low scores can export; report both totals honestly.

Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.

## Optional hand shaping

For manual geometry use `design_new` → `frame_set` → `panels_set`; `design_new` with replace/keep reruns stored rules; send `brief` explicitly to retain requirements on surface replacement. Read [HAND-SHAPING.md](HAND-SHAPING.md) for cages, `design_describe`, `catalog_find`, profiles and score fixes. Executable recipes: [docs/RECIPES.md](RECIPES.md). These references are optional before the first call.
