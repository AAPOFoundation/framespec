# Framespec agent guide

Extract stated fields, call `brief_set`, read scores, steer changed fields, then `design_export`. Builds surface/frame/panels; no catalogue calls. One storey/space, rectangular site.

## Sentence to brief

Stated fields only; never write defaults, guesses or commentary. L: m or `{ft:n,in:n}`; area: m2, `{ft2:n}`, `{rect:[L,L]}`, `{diameter:L}` (prefer objects to hand conversion). Bearings deg; z up.

| Field | Extract from the sentence |
|---|---|
| use | Explicit noun: studio, room, workshop, pavilion, shelter, kiosk (gazebo/bandstand→pavilion; canopy/shade/bus stop→shelter); other only if none fits |
| area_m2, headroom_m, height_max_m | Stated usable floor area; clear/inside height only (never default/cap); overall/max height cap ("9 ft max"→`{"ft":9}`) |
| form | Up to 3 stated words: barrel/arched→vault; curved shell/haunched→shell; cupola/hemisphere→dome; organic/double-curved→free; box, lantern, ring; low/tall |
| openings | id, kind (door/window/skylight), side (n/e/s/w/top), stated width_m, height_m, sill_m; top for skylights |
| site | Stated size_m: [a,b]; long_axis: ns/ew/any for site's longer side |
| axis, north_deg | Building's longer plan axis ns/ew; bearing of model +y clockwise from north |

Unstated headroom (omit from brief): 2.1 m for pavilion/shelter/kiosk, else 2.4 m. With height_max_m: max(1.8, min(default, height_max_m − 0.30)) m; round subtraction to 10 decimal places. Room capped at 2.45 m: 2.15 m. Stated headroom is unchanged. Defaults (unstored; omit unless stated): door 0.9 × 2.1 m, sill 0; window 1.2 × 1.2 m, sill 0.9; skylight 0.6 × 0.6 m; site long_axis any; north chosen to fit, else 0. Area, height cap, site, axis and form have no defaults. Planner supplies sections/spacings/sheet/profile; edits retain rules. Use is unscored (still store explicit nouns); unknown forms refused. Headroom ignores steel depth; vault ends stay open. Limits: [BRIEF.md](BRIEF.md).

B01: “A 40 m2 garden studio with 2.4 m headroom, barrel-vaulted, entrance facing north.” Call `brief_set` with:
```json
{"design":"studio","brief":{"use":"studio","area_m2":40,"headroom_m":2.4,"form":["vault"],"openings":[{"id":"door","kind":"door","side":"n"}]}}
```
New building: pass a new unused `design`. On a steer, omit `design` only if one design exists.

## Read and steer

Read both score (fabrication) and architecture: total, accepted (yes/no), limited_by. Acceptance on one does not prove the other. Check built dimensions/north, off-target fields (asked vs built), changes ([before,after]). `try` is a tested {tool,arguments} fix; send at most once if consistent, then re-read. Null means no tested improvement or no limit. Call `design_score` only for detailed rows/fixes.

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
Keep stored site; if none is stored and a steer says "stay on site", do not invent dimensions—send the size change and note no site constraint. Growth: 1.2 × asked area, or measured usable area if unasked. Openings merge by id, site by key; form replaces; null clears. Other requirements persist. Read changes/totals after each edit; on refusal fix the named field once, do not loop.

## Export

Call `design_export` with:
```json
{"format":"schedule"}
```
Formats: json = regenerable design.json (use for brief/eval handoff); schedule = CSVs, parts.json, bending.csv, NC1 blanks; dxf = patterns.dxf, blanks.dxf; forming.csv for double curvature; svg = plan/elevation. Fabricator pack: schedule + dxf to same out (default latest). All add preview.html; return paths/bytes/hashes. Low scores export; report both totals honestly.

Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.

## Optional hand shaping

For manual geometry use `design_new` → `frame_set` → `panels_set`; `design_new` with replace/keep reruns stored rules; send `brief` explicitly to retain requirements on surface replacement. Read [HAND-SHAPING.md](HAND-SHAPING.md) for cages, `design_describe`, `catalog_find`, profiles and score fixes. Executable recipes: [docs/RECIPES.md](RECIPES.md). These references are optional before the first call.
