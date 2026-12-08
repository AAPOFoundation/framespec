# Briefs and steering

`brief_set` turns structured requirements into a surface, frame and panels, measures the built skin and returns separate fabrication and architecture scores in one call. The agent translates the sentence to fields; the server does not parse prose. Scope: one storey, one space, a rectangular site.

Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.

```json
{"design":"studio","brief":{"use":"studio","area_m2":40,"headroom_m":2.4,"form":["vault"],"openings":[{"id":"door","kind":"door","side":"n"}]}}
```

`design` selects an existing design or creates that name. With no selector, the only design is used; an empty workspace creates design-N. Several designs require an explicit selector. The planner uses stored frame, panel and fabrication-profile rules where present, otherwise its defaults. Surface replacement through `design_new` with `name`, `replace:true`, `keep:true` and `surface` reruns those stored rules. Replacement stores only the supplied `spec.brief` or top-level `brief`; omission clears the old brief, including with `keep:true`. Without `keep`, surface replacement starts with no frame or panels. A full exported spec recreates its brief as well as its geometry.

The reply is at most 1,500 bytes. `score` retains the fabrication profile/total/accepted/limited_by; `architecture` gives its own total/accepted/limited_by. Acceptance is `yes` or `no` on each total. `built` contains kind, compass plan dimensions, height and north. `fields` gives measured requirements, with `asked` and `built` for any off target; use remains unscored; unknown form words are refused. Compact opening measurements are `[side, clear_width_m, clear_height_m, sill_m]`; headroom is `[at_m, usable_share]`; site is `[ew_m, ns_m, overrun_m]`.

`changes` maps each changed steering measure to `[before, after]`: usable area, effective headroom, footprint, headroom share, plan `[ew_m, ns_m]`, height, north, axis, site overrun and asked openings by id. It is empty on creation or a no-op. `try` is `{tool, arguments}` for a ready-to-send `brief_set` or `frame_set` call whose limiting row improved in a bounded trial, or null when neither total has a limiting row or no tested improvement was found. An empty patch replans the stored requirements, including after hand shaping; nulling every remaining field removes the brief, preserves geometry and rules, and returns architecture `{applies:false}` (unscored).

Architecture measures the actual skin, including replacements through `design_new` with `keep`. Its five rows are usable floor against asked area (weight 3), headroom share (2), opening passage (3), site/height/axis/ground/stated-plan fit (2), and honesty of the measured record (3). All except headroom are critical. Total is weighted mean times `0.6 + 0.4 × weakest critical`; the bar is 0.8. Absent area and openings do not count. No brief means no architecture total. The product's policy constants in `packages/core/src/modules/brief/architecture.ts` mirror the published judge thresholds: area full within 5%, zero at 6%; headroom share full at 0.25, zero at 0.1; site/height overrun full within 0.5 mm, zero at 0.1 m. Stated-plan error gets full credit within 0.005 m and zero at 0.1 m; diameter uses hull widths, allowing the 330° door gap. They are unverified design policy, not certification.

Use `design_score` only for detailed rows and fabrication fixes; `brief_set` already returns both totals. For brief audit/evaluation export `format:"json"`. JSON exports carry the full root `brief_measured`, including unasked openings, form and proportion diagnostics; export replies carry both totals too.

## Fields and limits

All brief fields are optional. Store only what the sentence states: not defaults, guesses, examples, titles or forum commentary. Clear/inside/headroom height is `headroom_m`; maximum/overall/under height is `height_max_m`. Pass imperial values as objects instead of hand-converting. Numeric dimensions are metres unless the name ends in m2 or deg.

A stated rectangle or diameter is stored as `plan_m` or `diameter_m` and built to those sides; `area_m2` is then not stored. When the sentence gives sides or a diameter, send them and omit area; the server builds to them.

**Stated imperial figures.** In `brief_set` (including steers) and `design_new.spec.brief`, every length accepts metres or `{"ft":n,"in":n}` (either key may be omitted; present values must be finite and nonnegative). Area accepts m2 or exactly one of `{"ft2":n}`, `{"rect":[L,L]}`, `{"diameter":L}`, with L a metre number or length object. The server uses 0.3048 m/ft, 0.0254 m/in and 0.09290304 m2/ft2; rectangle sides and diameters are stored separately, rounded half-up to 0.01 m before limits apply. Other object results round to 0.01; other metric numbers stay unchanged. Thus `{"rect":[{"ft":20},{"ft":13,"in":2}]}` stores `plan_m:[6.10,4.01]` and `{"diameter":{"ft":22}}` stores `diameter_m:6.71`. Only metric numbers are saved; replies include `converted` only when needed, mapping brief-relative paths (for example `plan_m[0]`, `plan_m[1]`, `diameter_m`, `area_m2`, `site.size_m[0]`, `openings[door].width_m`) to `{stated,stored}`.

| Field | Values and limits |
|---|---|
| use | studio, room, workshop, pavilion, shelter, kiosk, other; unscored. Preserve explicit nouns; gazebo/bandstand => pavilion, canopy/shade/bus stop => shelter; use other only if no enum fits |
| area_m2 | Usable floor, 4–400 m2 |
| plan_m | Two unordered building sides, each 2–40 m; product 4–400 m2; no axis for equal sides |
| diameter_m | Building diameter, 2–22.5 m; πd²/4 within 4–400 m2; exclusive with plan_m |
| headroom_m | Clear height to skin, 1.8–6 m |
| height_max_m | At least effective headroom + 0.3 m, at most 20 m |
| form | Up to three of vault, shell, dome, free, box, ring, lantern, low, tall; other words are refused |
| openings | Up to eight entries with unique ids |
| openings[].id | door, window, skylight; then door-2, window-2, skylight-2, etc.; generated if omitted; other ids are refused |
| openings[].kind | door, window or skylight; needed for a new opening |
| openings[].side | n, e, s, w or top; needed for a new opening; top only for skylights, skylights only top |
| openings[].width_m | Clear width 0.5–6 m; skylight east-west plan extent |
| openings[].height_m | Clear height 0.5–4 m; skylight north-south plan extent |
| openings[].sill_m | 0–3 m; sill + height ≤ height_max_m when specified; unused for skylights |
| site.size_m | Two lengths, each 2–100 m, in either order |
| site.long_axis | ns, ew or any, describing the site's longer side |
| axis | ns or ew, describing the building's longer plan extent |
| north_deg | Bearing of model +y clockwise from north, 0 ≤ value < 360; supply only if stated |

Defaults are unverified design assumptions, used without writing them into the stored brief: headroom 2.4 m for studio/room/workshop/other or absent use, 2.1 m for pavilion/shelter/kiosk; door 0.9 × 2.1 m at sill 0; window 1.2 × 1.2 m at sill 0.9; skylight 0.6 × 0.6 m; site long_axis any. These are not stated fields; do not send them unless the user stated them. North is chosen to meet the brief, otherwise zero. A supplied north is never changed to satisfy another requirement. Area, maximum height, site, axis and form have no defaults. Generated opening ids are door/window/skylight, then door-2, door-3, etc.

With height_max_m and no stated headroom_m, effective headroom is max(1.8, min(default, height_max_m − 0.30)) m; round the subtraction to 10 decimal places. Thus {use:"room",area_m2:15,height_max_m:2.45} defaults to 2.15 m headroom. Stated headroom is unchanged.

## Form and openings

Vault (barrel/arched) and shell (haunched/curved shell) use extrude; dome (cupola/hemisphere) uses revolve; free (organic/double-curved) uses patch or formfind; box, lantern and ring use cage. Low and tall are modifiers. Low conflicts with tall; any two of vault, dome, free, box and ring conflict. Shell can accompany vault or free.

Stated rectangles use vault or shell, short side as span and long side as length. Rise is the greater of half the span and the least rise clearing 60% of the span at headroom, capped by height_max_m; taller profiles use three tangent arcs. Stated diameters use a dome with base radius d/2 and rise min(d/2,height_max_m), inferring dome without storing a form word. A diameter below 2 × (headroom + 0.3) is refused. Stated sides for box, lantern, free, ring or cage are refused; use vault or shell, or area alone.

Without a form word or diameter, open ends can use an extrusion; windows, skylights or entrances on adjacent sides choose a cage. A chosen kind that cannot serve an opening is refused with a field and alternative form, such as box (cage). Extrude ends have no panels. A dome entrance is a full-height gap, not a punched door. Larger openings can meet a smaller request; the reply gives built clear dimensions and width_ratio/height_ratio against the requested or default sizes, with no reward for oversizing. Unasked openings remain visible in brief_measured and are not scored. Floor under an open skylight is uncovered. Headroom does not deduct member depth.

## Partial edits

Scalar values replace; form replaces the array; site merges keys; openings merge by id. `null` removes a field, returning to its default or to absent. Opening dimensions omitted from an edit retain their stored value. Dropping an opening removes its request before replanning.

With stated sides, taller and door moves hold the plan. “20% larger” sends each side or diameter multiplied by √1.2; the server rounds to 0.01 m. An area-only steer replaces the stored sides, and sides replace stored area; `changes.plan` shows before and after. Sending both in one patch is refused. Sides that cannot fit the site and axis with equal sides are refused during validation.

Without stated sides, partial edits retain stored frame/panel rules and use the existing proportions where possible. Taller changes clear height while preserving requested usable area; moving an end door can turn and resize a vault to keep it on its site. If area was unstated, an edit preserves the existing usable area without adding it to the stored brief. “20% larger” supplies `area_m2` as 1.2 times the asked area, or the measured usable area when none was asked; existing site constraints still apply. If no site is stored and no plot size is stated in the edit, “stay on site” does not create a `site` field; keep site absent rather than inventing dimensions. These edits preserve the other brief requirements; their envelope dimensions can change as needed to meet them.

```json
{"brief":{"openings":[{"id":"door","side":"w"}]}}
```

```json
{"brief":{"site":{"long_axis":null},"height_max_m":null,"openings":[{"id":"window","drop":true}]}}
```

Refusals use `brief_set.brief.<field>: what is wrong; what to do` and leave saved state unchanged. Planner searches are bounded: if a requirement cannot be reached, revise the named fields or form rather than treating a fabrication score as proof that the brief was met.
