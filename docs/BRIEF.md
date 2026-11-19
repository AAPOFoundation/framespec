# Briefs and steering

`brief_set` turns structured requirements into a surface, frame and panels, measures the built skin and returns a fabrication score in one call. The agent translates the sentence to fields; the server does not parse prose. Scope: one storey, one space, a rectangular site.

Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.

```json
{"design":"studio","brief":{"use":"studio","area_m2":40,"headroom_m":2.4,"form":["vault"],"openings":[{"id":"door","kind":"door","side":"n"}]}}
```

`design` selects an existing design or creates that name. With no selector, the only design is used; an empty workspace creates design-N. Several designs require an explicit selector. The planner uses stored frame, panel and fabrication-profile rules where present, otherwise its defaults. Surface replacement through `design_new` with `name`, `replace:true`, `keep:true` and `surface` reruns those stored rules and preserves the brief and placement. Without `keep`, surface replacement retains its original behaviour of starting with no frame, panels or brief. A full exported spec recreates its brief as well as its geometry.

The reply contains id, built kind/compass plan dimensions/height/north, score.profile/total/accepted/limited_by and fields. `met:true` or `met:false` describes each measured requirement; use and unknown form words are unscored. Fabrication acceptance is exactly the existing fabrication verdict. There is no architecture total yet. Use `design_score` for the full fabrication checks and fixes. JSON exports carry the full root `brief_measured`, including unasked openings.

## Fields and limits

All brief fields are optional. Store only what the sentence states. Numeric dimensions are metres unless the name ends in m2 or deg.

| Field | Values and limits |
|---|---|
| use | studio, room, workshop, pavilion, shelter, kiosk, other; unscored |
| area_m2 | Usable floor, 4–400 m2 |
| headroom_m | Clear height to skin, 1.8–6 m |
| height_max_m | At least effective headroom + 0.3 m, at most 20 m |
| form | Up to three words; unknown words remain stored and unscored |
| openings | Up to eight entries with unique ids |
| openings[].id | Lowercase letter, then lowercase letters/digits/hyphens; at most 40 characters; generated if omitted |
| openings[].kind | door, window or skylight; needed for a new opening |
| openings[].side | n, e, s, w or top; needed for a new opening; top only for skylights, skylights only top |
| openings[].width_m | Clear width 0.5–6 m; skylight east-west plan extent |
| openings[].height_m | Clear height 0.5–4 m; skylight north-south plan extent |
| openings[].sill_m | 0–3 m; sill + height ≤ height_max_m when specified; unused for skylights |
| site.size_m | Two lengths, each 2–100 m, in either order |
| site.long_axis | ns, ew or any, describing the site's longer side |
| axis | ns or ew, describing the building's longer plan extent |
| north_deg | Bearing of model +y clockwise from north, 0 ≤ value < 360; supply only if stated |

Defaults are unverified design assumptions, used without writing them into the stored brief: headroom 2.4 m for studio/room/workshop/other or absent use, 2.1 m for pavilion/shelter/kiosk; door 0.9 × 2.1 m at sill 0; window 1.2 × 1.2 m at sill 0.9; skylight 0.6 × 0.6 m; site long_axis any. North is chosen to meet the brief, otherwise zero. A supplied north is never changed to satisfy another requirement. Area, maximum height, site, axis and form have no defaults. Generated opening ids are door/window/skylight, then door-2, door-3, etc.

## Form and openings

Vault (barrel/arched) and shell (haunched/curved shell) use extrude; dome (cupola/hemisphere) uses revolve; free (organic/double-curved) uses patch or formfind; box, lantern and ring use cage. Low and tall are modifiers. Low conflicts with tall; any two of vault, dome, free, box and ring conflict. Shell can accompany vault or free.

Without a form word, open ends can use an extrusion; windows, skylights or entrances on adjacent sides choose a cage. A chosen kind that cannot serve an opening is refused with a field and alternative form, such as box (cage). Extrude ends have no panels. A dome entrance is a full-height gap, not a punched door. Larger openings can meet a smaller request; the reply gives built clear dimensions and width_ratio/height_ratio against the requested or default sizes, with no reward for oversizing. Unasked openings remain visible in brief_measured and are not scored. Floor under an open skylight is uncovered. Headroom does not deduct member depth.

## Partial edits

Scalar values replace; form replaces the array; site merges keys; openings merge by id. `null` removes a field, returning to its default or to absent. Opening dimensions omitted from an edit retain their stored value. Dropping an opening removes its request before replanning.

```json
{"brief":{"openings":[{"id":"door","side":"w"}]}}
```

```json
{"brief":{"site":{"long_axis":null},"height_max_m":null,"openings":[{"id":"window","drop":true}]}}
```

Refusals use `brief_set.brief.<field>: what is wrong; what to do` and leave saved state unchanged. Planner searches are bounded: if a requirement cannot be reached, revise the named fields or form rather than treating a fabrication score as proof that the brief was met.
