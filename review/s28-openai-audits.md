# Framespec s28 Deep Engineering Audits (OpenAI gpt-5.5-pro / gpt-5.5 / o3)

Compiled 2026-11-28. Includes flagship `gpt-5.5-pro` analyses (empirical Wave 1 failure breakdown + byte-capped guide diffs; ready-to-apply bit-identical performance diffs) and dual-model (`gpt-5.5` + `o3` + synthesis) audits of structural FE gaps and cladding rationalisation / DSTV NC1 exports.

---

# Empirical Wave 1 Failure Analysis & Surgical AGENT-GUIDE / Tool Contract Optimization (gpt-5.5-pro)

## 1. Quantitative failure taxonomy

Assumption: the JSON shows **60 visible failure rows** (`sample_failures`) out of **133 total failed runs** (`222 - 89`). Counts below are exact for the visible rows; as a share of all failures they are lower bounds.

| Category | Visible rows | % of visible failures | Lower-bound % of all 133 failures | Main evidence |
|---|---:|---:|---:|---|
| (a) Scorer artifact: unscored `use` synonym drift only | 26 | 43.3% | 19.5% | Only brief diff is `use ... != ...`; both fabrication and architecture accepted |
| (b) Genuine agent extraction/tool errors | 21 | 35.0% | 15.8% | Unstated `headroom_m`, extra `area_m2/form`, missed height cap, no JSON export/refusal loop |
| (c) Steering call-budget overruns | 2 | 3.3% | 1.5% | `B01-area`, no brief diffs, both scores accepted, calls = 4 or 7 |
| (d) Product/massing planner limitations | 11 | 18.3% | 8.3% | `arch_lim: brief-floor-area`, high fabrication score, no real extraction diff except unscored `use` |

Additional signals:

- `use` mismatch appears in **46/60** visible failures, but only **26** are pure scorer artifacts. The other 20 have real extraction or planner failures too.
- Genuine extraction breakdown:
  - **17 rows** include extra unstated `headroom_m` or other extra fields.
  - **5 rows** are B16-style unstated `headroom_m`.
  - **12 rows** are unseen/forum-brief extra fields.
  - **2 rows** show missed/incorrect `height_max_m` around the 2.74 m imperial cap.
  - **3 rows** are `U01` refusal loops with `no json export`.
  - **1 row** is B17-mini losing required fields after a refusal.
- Product/planner rows are concentrated in unseen tasks: `U36 x3`, `U37 x3`, `U04 x3`, `U21 x1`, `U42 x1`.

Model split for visible rows:

| Model | Artifact | Extraction/tool | Budget | Product/planner | Total visible failures |
|---|---:|---:|---:|---:|---:|
| gpt-5.5 | 11 | 14 | 1 | 6 | 32 |
| gpt-5.4 | 7 | 4 | 0 | 5 | 16 |
| gpt-5.4-mini | 4 | 1 | 1 | 0 | 6 |
| gpt-5.6-sol | 4 | 2 | 0 | 0 | 6 |

If the scorer ignored or normalized unscored `use`, the known pass count would rise from **89/222** to at least **115/222** before addressing hidden failures.

---

## 2. Surgical proposed edits

### `docs/AGENT-GUIDE.md`

Replace everything before `## Optional hand shaping` with the following; leave the optional section unchanged. This is intentionally compact and below the 4,096-byte pre-section cap.

```md
# Framespec agent guide

Extract stated requirements, call `brief_set`, inspect its scores, steer changed fields, then `design_export`. `brief_set` builds surface/frame/panels; no catalogue calls. One storey/space, rectangular site.

## Sentence to brief

Store only stated requirements; never write defaults, guesses, examples or forum commentary. Lengths: m or `{ft:n,in:n}`; area: m2, `{ft2:n}`, `{rect:[L,L]}`, `{diameter:L}`. Prefer objects to hand conversion. Bearings degrees; z up.

| Field | Extract |
|---|---|
| use | Explicit noun: studio, room, workshop, pavilion, shelter, kiosk. gazebo/bandstand -> pavilion; canopy/shade/bus stop -> shelter. `other` only if none fits. |
| area_m2 | Stated usable floor area only. |
| headroom_m | Stated clear/inside/headroom height only; not default or overall cap. |
| height_max_m | Stated maximum/overall/under height; "9 ft max/high" -> `{"ft":9}`. |
| form | Stated words only: barrel/arched -> vault; curved shell/haunched -> shell; cupola/hemisphere -> dome; organic/double-curved -> free; box/lantern/ring; low/tall. |
| openings | id, kind door/window/skylight, side n/e/s/w/top, stated width/height/sill. |
| site | Stated plot `size_m:[a,b]`; `long_axis` ns/ew/any for site's longer side. |
| axis,north_deg | Stated building long axis ns/ew; model +y bearing clockwise from north. |

Unstored defaults: headroom 2.1 m for pavilion/shelter/kiosk, otherwise 2.4 m; with height_max_m and no stated headroom use max(1.8,min(default,height_max_m-0.30)). Door/window/skylight sizes, site long_axis and north may default. Area, height cap, site, axis and form do not. Do not send unstated `headroom_m`, `area_m2`, `form` or site. Use is unscored but store explicit nouns. Unknown forms are refused; headroom ignores steel depth; vault ends stay open. Limits: [BRIEF.md](BRIEF.md).

Example:
```json
{"design":"studio","brief":{"use":"studio","area_m2":40,"headroom_m":2.4,"form":["vault"],"openings":[{"id":"door","kind":"door","side":"n"}]}}
```
New building: pass a new unused `design`; omit `design` on a steer only if one design exists.

## Read and steer

In the `brief_set` reply read both `score` and `architecture` totals/accepted/limited_by; call `design_score` only for detailed rows/fixes. Acceptance on one does not prove the other. Check `built`, off-target `fields` and `changes`. `try` is a tested `{tool,arguments}` improvement; send it at most once if consistent, then inspect the reply.

Steer with changed fields only: `{"brief":{"headroom_m":2.8}}`, `{"brief":{"openings":[{"id":"door","side":"w"}]}}`, `{"brief":{"area_m2":48}}`. "20% larger" = 1.2 x asked area, or measured usable area if no asked area. Stored requirements persist; openings merge by id, site by key, form replaces, null clears. If no site is stored and a steer says "stay on site", do not invent/ask for plot in eval; send the size change and note no site constraint. If refused, fix the named field once or ask; do not loop.

## Export

Call `design_export` with `{"format":"json"}` for brief/eval handoff; use schedule/dxf for fabricator packs. Every export adds preview.html. Low scores can export; report both totals honestly.

Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.
```

### `docs/BRIEF.md`

Minimal diff:

```diff
@@
-All brief fields are optional. Store only what the sentence states. Numeric dimensions are metres unless the name ends in m2 or deg.
+All brief fields are optional. Store only what the sentence states: not defaults, guesses, examples, titles or forum commentary. Clear/inside/headroom height is `headroom_m`; maximum/overall/under height is `height_max_m`. Pass imperial values as objects instead of hand-converting. Numeric dimensions are metres unless the name ends in m2 or deg.
@@
-| use | studio, room, workshop, pavilion, shelter, kiosk, other; unscored |
+| use | studio, room, workshop, pavilion, shelter, kiosk, other; unscored. Preserve explicit nouns; gazebo/bandstand => pavilion, canopy/shade/bus stop => shelter; use other only if no enum fits |
@@
-Defaults are unverified design assumptions, used without writing them into the stored brief: headroom 2.4 m for studio/room/workshop/other or absent use, 2.1 m for pavilion/shelter/kiosk; door 0.9 × 2.1 m at sill 0; window 1.2 × 1.2 m at sill 0.9; skylight 0.6 × 0.6 m; site long_axis any. North is chosen to meet the brief, otherwise zero. A supplied north is never changed to satisfy another requirement. Area, maximum height, site, axis and form have no defaults. Generated opening ids are door/window/skylight, then door-2, door-3, etc.
+Defaults are unverified design assumptions, used without writing them into the stored brief: headroom 2.4 m for studio/room/workshop/other or absent use, 2.1 m for pavilion/shelter/kiosk; door 0.9 × 2.1 m at sill 0; window 1.2 × 1.2 m at sill 0.9; skylight 0.6 × 0.6 m; site long_axis any. These are not stated fields; do not send them unless the user stated them. North is chosen to meet the brief, otherwise zero. A supplied north is never changed to satisfy another requirement. Area, maximum height, site, axis and form have no defaults. Generated opening ids are door/window/skylight, then door-2, door-3, etc.
@@
-Use `design_score` for both sets of rows and fabrication fixes. JSON exports carry the full root `brief_measured`, including unasked openings, form and proportion diagnostics; export replies carry both totals too.
+Use `design_score` only for detailed rows and fabrication fixes; `brief_set` already returns both totals. For brief audit/evaluation export `format:"json"`. JSON exports carry the full root `brief_measured`, including unasked openings, form and proportion diagnostics; export replies carry both totals too.
@@
-If area was unstated, an edit preserves the existing usable area without adding it to the stored brief. “20% larger” supplies `area_m2` as 1.2 times the asked area, or the measured usable area when none was asked; existing site constraints still apply. These edits preserve the other brief requirements; their envelope dimensions can change as needed to meet them.
+If area was unstated, an edit preserves the existing usable area without adding it to the stored brief. “20% larger” supplies `area_m2` as 1.2 times the asked area, or the measured usable area when none was asked; existing site constraints still apply. If no site is stored and no plot size is stated in the edit, “stay on site” does not create a `site` field; keep site absent rather than inventing dimensions. These edits preserve the other brief requirements; their envelope dimensions can change as needed to meet them.
```

### `packages/mcp/src/tools/index.ts`

No schema/runtime change; only short contract text. Proposed diff:

```diff
@@
-export const instructions = 'One design: brief_set stated sentence fields; omit others (defaults apply). Steer it: brief_set; design_export when both totals accepted. ' +
-  'frame_set/panels_set keep brief. Low scores export. ' +
+export const instructions = 'Brief: stated fields only; omit defaults/guesses. Use explicit studio/room/workshop/pavilion/shelter/kiosk; other only if none. ' +
+  'Height cap->height_max_m; pass imperial objects. Steer once with changed fields; no stored site=no invented site; try once; export even low scores. ' +
+  'frame_set/panels_set keep brief. ' +
@@
-  { name: 'design_export', description: 'Workspace: format + preview.html. Defaults: only design, out latest. Returns paths/total/accepted/notice.',
+  { name: 'design_export', description: 'Workspace export + preview.html. json for regenerable/eval; schedule/dxf for fab. Defaults: only design, out latest. Returns paths/total/accepted/notice.',
@@
-  { name: 'brief_set', description: 'Sentence fields only; omit others. Merge/build/score same design. Default only design/new design-N; design names/creates. Returns dimensions/both totals/changes/fields/try.',
+  { name: 'brief_set', description: 'Stated fields only; omit defaults/guesses; explicit use noun; height cap->height_max_m. Merge/build/score same design. Default only design/new design-N; design names/creates. Returns dimensions/both totals/changes/fields/try.',
```

This targets the real top modes without changing validation or planner behavior.

---

## 3. Exact proposed `framespec-design` plugin skill rules, including s27 R1

```md
# framespec-design

Use Framespec MCP for one-storey, one-space building briefs. Prefer `brief_set` over manual geometry. Do not call catalogue tools for brief tasks.

## Core workflow

1. New brief: call `brief_set` once with stated fields only, then export.
2. Steering: call `brief_set` with only changed fields. Treat the `brief_set` result as the read; it already includes fabrication `score`, `architecture`, `built`, `fields`, `changes`, and `try`.
3. Call `design_score` or `design_describe` only if the user asks for detailed diagnostics or the returned `try` is insufficient.
4. Always call `design_export` after a successful design. For evaluated/brief handoff tasks use `{"format":"json"}`. Use `schedule`/`dxf` only when a fabrication pack is requested. Export even when scores are low; report both totals honestly.

## Extraction rules

- Store only requirements explicitly stated by the user. Never store server defaults, guesses, examples, titles, or forum commentary.
- `use`: if the text says studio, room, workshop, pavilion, shelter, or kiosk, send that exact enum. gazebo/bandstand => pavilion. canopy/shade/bus stop => shelter. Use `other` only when none fits. Do not omit an explicit use noun.
- `area_m2`: only stated usable floor area.
- `headroom_m`: only stated clear/inside/headroom height. Never send default headroom.
- `height_max_m`: stated maximum/overall/under-height cap. Do not convert a height cap into headroom.
- Imperial: pass exact objects (`{ft,in}`, `{ft2}`, `{rect:[L,L]}`, `{diameter:L}`) instead of hand-converting or rounding.
- `form`: only canonical stated forms: vault, shell, dome, free, box, ring, lantern, low, tall. Map common words; omit/ask on unknown words rather than inventing.
- Openings need kind and side for new entries. Edits merge by id.
- Do not add `area_m2`, `headroom_m`, `form`, `site`, or openings because they are plausible defaults.

## s27 R1: budgeted steering / “stay on site”

For each steering request:

1. Make exactly one `brief_set` patch containing only changed fields.
2. For “20% larger”, set `area_m2` to `1.2 * asked area`; if no asked area exists, use measured usable area from the prior result.
3. “Stay on site” preserves an existing stored `site`. If no site is stored and no plot dimensions are stated, do not ask for or invent a site in eval; send the area change only and state that no site constraint was stored.
4. If `brief_set` returns a consistent `try`, send it at most once. Otherwise export/report. Do not loop through extra reads or repeated replans.

## Refusals and limits

- On refusal, fix or remove only the named offending field and retry once. Do not repeat the same refused call.
- If the planner cannot meet area/site/height after one consistent `try`, do not change the brief to game the score. Export/report the architecture limitation.
- Preliminary design data only; not certified. A licensed structural engineer must verify before fabrication or construction.
```


---

# Bit-Identical Performance Optimization Patch Set for brief_set Cages & Formfind (gpt-5.5-pro)

Below, line numbers are from the files exactly as pasted in the prompt.

## 1. Root-cause breakdown

| Hot path | Verified refs | Algorithmic issue |
|---|---:|---|
| Massing search re-measures full geometry up to 6 times | `massing/plan.ts:160-203`, full read at `:161`, geometry eval at `:116-119` | Every iteration rebuilds/evaluates the surface document and calls full `measure`, even though iterations 2–5 only need fields used by `unmet(...)` and steering corrections. |
| `measure` always probes synthetic “unasked” openings | `massing/measure.ts:22-32` | For non-exact skins it appends every missing side as `unasked-*`, then sends all wall openings to `meshOpenings` at `:31-32`. These synthetic probes are needed for final suggestions/exports, but not for internal search rejection. |
| `meshOpenings` is candidate × triangle brute force | `massing/openings.ts:57-64`, `:73-104` | Each side opening creates ~`r.n/2` candidates, then scans every near triangle and performs repeated polygon `clip`/`band` allocations. Complexity is roughly `O(openings * candidates * triangles)`. |
| Repeated section silhouettes | `massing/measure.ts:44-53` | `sectionPeaks(model.triangles, angle, 2048)` is recomputed for every requested wall opening, even when angles are identical. |
| Cages pay derivative jets for position-only bounds | `cage/measure.ts:43-72`, boundary loop at `:111-122`; surface eval at `cage/surface.ts:131-149` | `extremes(...)` and boundary length only use positions, but call `S.jet(...).p`, computing derivatives/normals/refinement transforms unnecessarily. |
| Plan/build duplicate materialization | `massing/plan.ts:116-119`, `design.ts:78-84`, cage build at `design.ts:49`, non-cage build at `design.ts:97-100` | `brief_set` first searches/measures massing, then `buildDoc` rematerializes the same cage/formfind/normalised surface and measures brief again. |
| Ungated post-build frame-spacing trials | `mcp/steering.ts:59-68` | Two rebuilt/rescored frame-spacing candidates are tried even when the limiting row is not frame-spacing-sensitive. |

## 2. Ranked top-5 bit-identical optimizations

1. **Internal-search measurement mode:** skip synthetic unasked opening probes on iterations 2–5, then always reread full measurement for any returned plan/refusal. Includes local `sectionPeaks` memoization.  
2. **`meshOpenings` bbox broad phase:** preserve triangle order, but skip clip/band work for triangles whose bbox cannot change width/height/sill.  
3. **Cage position-only measurement:** use `S.point` instead of `S.jet(...).p` in cage bounds/boundary code.  
4. **Plan→build handoff:** pass the already materialized/evaluated surface from `massing.plan` into `buildDoc` through an ephemeral, non-enumerable, same-input handoff and verify canonical geometry before reuse.  
5. **Steering suggestion gate:** add/check exact row dependency metadata so frame-spacing trials only run when the limiting row can change under spacing.

The ready diffs below implement the first three.

---

## 3. Ready-to-apply unified diff for top 3

```diff
diff --git a/packages/core/src/modules/massing/measure.ts b/packages/core/src/modules/massing/measure.ts
--- a/packages/core/src/modules/massing/measure.ts
+++ b/packages/core/src/modules/massing/measure.ts
@@ -7,7 +7,8 @@ import { meshOpenings } from './openings.ts';
 import { floor } from './floor.ts';
 import { sky } from './sky.ts';
 import { sectionPeaks } from './sections.ts';
-export function measure(doc: Document, brief: Brief, get: Get): Measured {
+export type MeasureOptions = { requestedOpeningsOnly?: boolean };
+export function measure(doc: Document, brief: Brief, get: Get, options: MeasureOptions = {}): Measured {
   const north = brief.north_deg ?? doc.north_deg ?? doc.brief_measured?.north_deg ?? 0, h = headroom(brief), s = doc.surface;
   const model = skin(doc, get, 0), geometry = north === 0 ? model : { ...model,
     triangles: model.triangles.map(t => t.map(p => compass(p, north)) as typeof t),
@@ -19,14 +20,14 @@ export function measure(doc: Document, brief: Brief, get: Get): Measured {
   const ew = hi[0] - lo[0], ns = hi[1] - lo[1];
   const forms = formValues(model, formRaster, h, s.kind === 'revolve', footprint);
   forms.plan_fill = footprint / (ew * ns); forms.height_over_sqrt_footprint = hi[2] / Math.sqrt(footprint);
-  const asked = brief.openings ?? [], all: Opening[] = [...asked];
-  if (s.kind === 'extrude') for (const [side, angle] of Object.entries({ n: 0, e: 90, s: 180, w: 270 })) {
+  const asked = brief.openings ?? [], all: Opening[] = [...asked], synthetic = !options.requestedOpeningsOnly;
+  if (synthetic && s.kind === 'extrude') for (const [side, angle] of Object.entries({ n: 0, e: 90, s: 180, w: 270 })) {
     if (Math.abs(((angle - north + 360) % 180)) < 1e-8 && !asked.some(o => o.side === side))
       all.push({ id: `unasked-${side}`, kind: 'door', side: side as Opening['side'] });
   }
-  if (s.kind === 'revolve' && s.profile.segments.at(-1)!.to[0] > 0 && !asked.some(o => o.side === 'top'))
+  if (synthetic && s.kind === 'revolve' && s.profile.segments.at(-1)!.to[0] > 0 && !asked.some(o => o.side === 'top'))
     all.push({ id: 'unasked-top', kind: 'skylight', side: 'top' });
-  if (!exact) for (const side of ['n', 'e', 's', 'w'] as const) if (!asked.some(o => o.side === side))
+  if (synthetic && !exact) for (const side of ['n', 'e', 's', 'w'] as const) if (!asked.some(o => o.side === side))
     all.push({ id: `unasked-${side}`, kind: 'door', side });
   const walls = all.filter(o => o.side !== 'top');
   const wallOpenings = exact ? walls.map(exact.opening) : meshOpenings(geometry.triangles, sampled, walls, h, asked);
@@ -42,13 +43,15 @@ export function measure(doc: Document, brief: Brief, get: Get): Measured {
     overrun = brief.site.long_axis === 'ns' ? nsFit : brief.site.long_axis === 'ew' ? ewFit : Math.min(nsFit, ewFit);
   }
   const shares: Record<string, number | null> = {};
+  const sections = new Map<number, ReturnType<typeof sectionPeaks>>();
   for (const o of asked) {
     if (o.side === 'top') { shares[o.id] = null; continue; }
     const w = o.width_m ?? (o.kind === 'door' ? 0.9 : o.kind === 'window' ? 1.2 : 0.6);
     const height = o.height_m ?? (o.kind === 'door' ? 2.1 : o.kind === 'window' ? 1.2 : 0.6);
     // The outer silhouette reaches down to the floor, including at an open end.
     const angle = (north + (o.side === 'e' || o.side === 'w' ? 90 : 0)) * Math.PI / 180;
-    const section = sectionPeaks(model.triangles, angle, 2048);
+    let section = sections.get(angle);
+    if (!section) { section = sectionPeaks(model.triangles, angle, 2048); sections.set(angle, section); }
     const silhouette = section.peaks.reduce((sum, p) => sum + (Number.isFinite(p.z) ? Math.max(0, p.z) : 0), 0) * section.step;
     shares[o.id] = silhouette > 0 ? round(w * height / silhouette) : null;
   }
diff --git a/packages/core/src/modules/massing/plan.ts b/packages/core/src/modules/massing/plan.ts
--- a/packages/core/src/modules/massing/plan.ts
+++ b/packages/core/src/modules/massing/plan.ts
@@ -127,6 +127,19 @@ export class MassingRefusal extends Error {
 }
 const finish = (candidate: Plan) => { if (candidate.unmet.length) throw new MassingRefusal(candidate); return candidate; };
 
+const searchMeasureOptions = { requestedOpeningsOnly: true } as const;
+const searchProbe = (brief: Brief, input: Input, evaluation: number, read: typeof measure) => {
+  if (read !== measure || evaluation === 1 || evaluation === 6) return false;
+  const s = input.surface as any;
+  if (s.kind === 'extrude' || s.kind === 'revolve') return false;
+  const asked = brief.openings ?? [];
+  return (['n', 'e', 's', 'w'] as const).some(side => !asked.some(o => o.side === side));
+};
+const exactPlan = (input: Input, brief: Brief, get: Get, read: typeof measure, evaluations: number): Plan => {
+  const m = read(evaluated(input, get), brief, get);
+  return { ...input, measured: m, unmet: unmet(m, brief), evaluations };
+};
+
 /** Retain accepted proportions; only a refused existing extrusion gets one fresh-brief attempt. */
 export function plan(brief: Brief, get: Get, previous?: Spec, read: typeof measure = measure): Plan {
   try { return search(brief, get, previous, read); } catch (error) {
@@ -147,7 +160,7 @@ export function plan(brief: Brief, get: Get, previous?: Spec, read: typeof measu
 function search(brief: Brief, get: Get, previous?: Spec, read: typeof measure = measure): Plan {
   const start = previous?.brief && previous.surface.kind === 'extrude' && JSON.stringify(previous.brief.form) === JSON.stringify(brief.form) ?
     { ...brief, headroom_m: Math.min(2.1, headroom(previous.brief)) } : brief;
-  let input = steering(seed(start, get), brief, previous, get), best: Plan | undefined;
+  let input = steering(seed(start, get), brief, previous, get), best: Plan | undefined, bestInput: Input | undefined, bestExact = true;
   // B10's rounded starting cap misses its requested area; solve the same cap exactly before evaluating the plan.
   if (input.surface.kind === 'revolve' && brief.form?.includes('low') && brief.area_m2) {
     const h = headroom(brief), rise = 2.6, delta = rise - h;
@@ -158,13 +171,22 @@ function search(brief: Brief, get: Get, previous?: Spec, read: typeof measure =
       segments: [{ to: [crown, rise - R + Math.sqrt(R * R - crown * crown)], radius_m: R, bulge: 'right' }] } } };
   }
   for (let evaluation = 1; evaluation <= 6; evaluation++) {
-    const m = read(evaluated(input, get), brief, get), faults = unmet(m, brief);
+    const doc = evaluated(input, get), fast = searchProbe(brief, input, evaluation, read);
+    const m = fast ? read(doc, brief, get, searchMeasureOptions) : read(doc, brief, get), faults = unmet(m, brief);
     const candidate: Plan = { ...input, measured: m, unmet: faults, evaluations: evaluation };
-    if (!best || faults.length < best.unmet.length || faults.length === best.unmet.length &&
-      Math.abs(m.usable_m2 - (brief.area_m2 ?? m.usable_m2)) < Math.abs(best.measured.usable_m2 - (brief.area_m2 ?? m.usable_m2))) best = candidate;
+    const better = !best || faults.length < best.unmet.length || faults.length === best.unmet.length &&
+      Math.abs(m.usable_m2 - (brief.area_m2 ?? m.usable_m2)) < Math.abs(best.measured.usable_m2 - (brief.area_m2 ?? m.usable_m2));
+    if (better) { best = candidate; bestInput = input; bestExact = !fast; }
     const s = input.surface as any;
-    if (!faults.length || s.kind === 'extrude' || s.kind === 'revolve') return finish(candidate);
+    if (!faults.length || s.kind === 'extrude' || s.kind === 'revolve') {
+      if (!fast) return finish(candidate);
+      const full = read(doc, brief, get);
+      return finish({ ...input, measured: full, unmet: unmet(full, brief), evaluations: evaluation });
+    }
     if (evaluation === 6) break;
@@ -200,5 +222,6 @@ function search(brief: Brief, get: Get, previous?: Spec, read: typeof measure =
     input = { ...input, surface: next as Surface };
   }
-  return finish({ ...best!, evaluations: 6 });
+  const closest = bestExact ? best! : exactPlan(bestInput!, brief, get, read, 6);
+  return finish({ ...closest, evaluations: 6 });
 }
diff --git a/packages/core/src/modules/massing/openings.ts b/packages/core/src/modules/massing/openings.ts
--- a/packages/core/src/modules/massing/openings.ts
+++ b/packages/core/src/modules/massing/openings.ts
@@ -3,6 +3,21 @@ import type { Opening, OpeningMeasure, Triangle } from './types.ts';
 import { dimensions, round } from './types.ts';
 import type { Raster } from './mesh.ts';
 type Polygon = Point3[];
+type BoxedTriangle = { triangle: Triangle; lo: Point3; hi: Point3; reach: number };
+const boxedTriangles = (triangles: Triangle[], depth: number, sign: number): BoxedTriangle[] => triangles.map(triangle => {
+  const lo: Point3 = [Infinity, Infinity, Infinity], hi: Point3 = [-Infinity, -Infinity, -Infinity];
+  for (const p of triangle) for (let a = 0; a < 3; a++) {
+    const x = p[a]!;
+    if (x < lo[a]!) lo[a] = x;
+    if (x > hi[a]!) hi[a] = x;
+  }
+  return { triangle, lo, hi, reach: sign * (sign > 0 ? hi[depth]! : lo[depth]!) };
+});
+const overlaps = (b: BoxedTriangle, axis: number, lo: number, hi: number) => b.hi[axis]! >= lo && b.lo[axis]! <= hi;
+const gap = (


---

## Structural Engineering & FE Gap Analysis (gpt-5.5 + o3 Synthesis)

# Framespec Structural Engineering & FE Gap Analysis  
## Consolidated Chief Engineer Report — `wholeframe.mjs`, buckling, and AS/NZS 1170.2 wind uplift

### Evidence standard

This synthesis accepts only claims supported by the actual code behaviours shown in the reviews. Unsupported numerical examples, invented precision, and speculative line-number-style assertions are rejected. No finding below relies on hallucinated line numbers.

---

## 1. Executive conclusion

`judge/lib/wholeframe.mjs` is a **linear elastic screening model**, not a structural design verifier.

The highest engineering risk is not numerical round-off; it is **scope and model-form error**:

1. The whole-frame solver is currently used as a **promotion/rescue path** when a beam/purlin row exceeds a limit. It is not run as a general validation screen for all structures.
2. Crossings are idealised as **perfect translational ties** with **released rotations between crossing lines**. That is not a bolted-connection design check.
3. The model has no demonstrated checks for **global buckling, snap-through, second-order effects, member buckling, lateral-torsional buckling, connection slip, support/foundation capacity, or AS/NZS 1170.2 uplift anchorage**.
4. Existing wording such as “moment-resisting joints are assumed throughout” conflicts with the actual whole-frame crossing model and must be replaced.

Framespec may use the whole-frame result as a **preliminary engineering indicator**, but it must not imply certified structural adequacy.

---

## 2. Confirmed code facts

The following behaviours are confirmed from the code snippets supplied.

### 2.1 Crossing model

Contacts are converted into shared translational nodes:

```js
const contacts = memberContacts(...)
for (const c of contacts) {
  const n = nodeOf(c.at)
  for (const id of [c.a,c.b]) hits.get(id).push({point:c.at,node:n})
}
```

Rotations are grouped by line in bolted mode:

```js
const tag = mode === 'rigid' ? 'all' : e.line;
...
rot[n].set(tag,g)
```

Therefore, in the default bolted-crossing idealisation:

- translations are tied at accepted crossings;
- rotations are continuous along each member line;
- rotations are released between crossing lines;
- bolt slip, bolt strength, bearing, prying, eccentricity, local plate flexibility, and weld/bolt design are not checked.

### 2.2 Support model

Supports fix translations only unless explicit translational DOFs are supplied:

```js
const fixedTrans = new Map(fixed.map(f => [f.node,new Set(f.dofs ?? [0,1,2])]))
```

Support rotations remain free. This is closer to pinned feet than fixed bases.

### 2.3 Torsion gauge

The bolted mode removes one local rotational datum on straight lines:

```js
if (mode === 'bolted')
  for (let li=0; li<lineInfo.length; li++)
    if (lineInfo[li].straight) {
      const g = groups.find(x => x.line === li);
      if (g) gauges.add(g.id);
    }
...
if (!(k === 0 && gauges.has(g.id))) g.dofs[k] = N++;
```

This is a mathematical gauge for an otherwise free torsional datum. It is **not** evidence that torsion is generally eliminated from curved or kinked members.

### 2.4 Mesh

The whole-frame model defaults to a 0.4 m step:

```js
mesh(d,ctx,{step=.4,geometrySamples=192,loadMode='edges'}={})
```

No convergence check is shown.

### 2.5 Panel load distribution

The panel-load logic converts panel area load into edge point loads. The total load may be conserved, but the distribution is to panel perimeter edges, not necessarily to the real tributary members or sheeting span direction.

### 2.6 Promotion-only gate

The solver is called only when an existing beam row has exceeded its limit:

```js
const needed = rows.some(r =>
  r.status === 'ok' &&
  ids[r.id] &&
  r.evidence.over > 0
);
const result = needed ? reading(d,ctx) : null;
```

Therefore, beam-passing rows are not independently validated by the whole-frame solver.

### 2.7 R62 / footed hard ratio

The interim `footed_hard_ratio = 0.89` applies only to a narrow case:

```js
const hardRatio =
  row.id === 'prelim-purlin-deflection' &&
  row.evidence.footed_over > 0
    ? ctx.thresholds.checks[row.id].params.footed_hard_ratio
    : 1;

const passed = !beam && maximum !== null && maximum <= hardRatio;
```

It is not a general second-order, buckling, stability, or foundation-thrust allowance.

---

## 3. Cross-examination of the two reviews

| Topic | Reviewer A | Reviewer B | Chief Engineer disposition |
|---|---:|---:|---|
| Translationally tied crossings with released crossing rotations | Correct | Mostly correct | Accepted. This is the actual bolted-mode whole-frame idealisation. |
| “Moment-resisting joints throughout” contradiction | Correct | Correct in principle | Accepted, but replacement wording must say **member-line continuity**, not “all member ends rigid”. |
| Connection slip, bolt strength, bearing, eccentricity not checked | Correct | Correct | Accepted. High-impact modelling limitation. |
| Claim that welded crossings are necessarily unconservative | Not asserted strongly | Overstated | Modified. If the real joint is welded, the model may understate crossing moment transfer and misallocate moments; not always unconservative for every response quantity. |
| Torsion gauge interpretation | Correct | Incorrect | Reviewer B’s statement that torsion is eliminated for curved/kinked/sloped lines is rejected. The shown code gauges one rotational datum on straight lines only. |
| Numerical claims such as “racking stiffness ≥ 2×” or dome sensitivity “×1.6” | Not relied upon | Unsupported | Rejected as unverified examples. |
| 0.4 m mesh without convergence | Correct | Partly correct | Accepted only as a convergence-risk finding. Unsupported condition-number, pivot, and decibel claims are rejected unless separately proven from solver code and test cases. |
| Panel edge load lumping | Correct | Partly correct | Accepted. Load is perimeter-edge based. Unsupported percentage errors and flat-slab examples are not adopted as facts. |
| Promotion-only gate | Correct | Correct | Accepted. This is one of the most important confirmed risks. |
| R62 / 0.89 hard ratio | Correct | Partly correct | Accepted that it is limited and not a substitute for stability analysis. Reviewer B’s arbitrary recommendation to change it to 0.8 is not adopted without calibration. |
| Buckling / snap-through screen | Correct concept | Correct concept | Accepted as required additional screening, but must be labelled preliminary and non-certifying. |
| AS/NZS 1170.2 uplift screen | Correct concept | Correct concept | Accepted as required additional screening. It must not claim AS/NZS compliance unless coefficients and site data are independently verified. |
| `verify_wholeframe.py` | N/A | Provided | Not adopted. It does not reproduce the actual solver model sufficiently; see Section 9. |

---

## 4. Ranked engineering findings

## Critical 1 — Whole-frame analysis is promotion-only, not validation

### Evidence

The solver is called only when a beam row has already exceeded its limit:

```js
const needed = rows.some(r =>
  r.status === 'ok' &&
  ids[r.id] &&
  r.evidence.over > 0
);
const result = needed ? reading(d,ctx) : null;
```

### Engineering impact

A structure can pass the preliminary beam checks without ever receiving a whole-frame analysis. This misses:

- global sway;
- flexible support settlement;
- shallow arch thrust effects;
- compression-dominated gridshell behaviour;
- wind uplift reaction reversal;
- load-path errors from tributary assumptions;
- frame instability despite acceptable individual beam deflection.

### Required action

Framespec must not present a beam-passing structure as whole-frame validated unless the whole-frame model has actually run.

Add explicit exported evidence:

```json
{
  "whole_frame": {
    "run": false,
    "reason": "promotion_only_gate_not_triggered",
    "note": "Beam-passing rows were not independently validated by the whole-frame model."
  }
}
```

For any design advertised as “accepted”, at minimum run:

1. gravity whole-frame screening;
2. stability/buckling screening;
3. uplift screening where roof or cladding surfaces exist.

---

## Critical 2 — Crossing connections are idealised as perfect translational ties

### Evidence

Crossing contacts become common translational nodes, while rotations remain line-specific in bolted mode.

### Engineering impact

The solver assumes:

| Behaviour | Current model |
|---|---|
| Translational slip | zero |
| Bolt-hole clearance | zero |
| Bearing deformation | not checked |
| Bolt shear/tension | not checked |
| Bracket/prying flexibility | not checked |
| Eccentricity between member centrelines | ignored |
| Moment transfer between crossing lines | none |
| Bending continuity along same member line | yes |

This is potentially unconservative where frame stiffness depends on shear transfer through many crossings, for example:

- orthogonal roof grids;
- barrel vaults with purlin/rib crossings;
- single-layer domes or gridshells;
- radial-to-ring grids;
- offset tube crossings with cleats or saddle brackets.

### Required action

Whole-frame promotion may only be reported with an explicit assumption:

> Crossing translations are idealised as tied. Crossing rotations are released between member lines. Connection strength, stiffness, slip, eccentricity, bolt design, weld design and bearing have not been checked.

Do not describe the structure as having “moment-resisting joints throughout”.

---

## Critical 3 — Buckling, snap-through and second-order stability are outside the solver scope

### Evidence

The confirmed whole-frame model is a small-displacement, linear elastic frame model. No geometric stiffness, nonlinear equilibrium path, imperfection sensitivity, member buckling design, lateral-torsional buckling design, or snap-through check is shown.

### Engineering impact

Linear stress and deflection may appear acceptable in structures governed by instability, including:

- shallow arches;
- domes;
- single-layer gridshells;
- compression rings;
- long unbraced CHS/RHS members;
- frames where service deflection is a material fraction of rise or depth.

### Required action

Add a **preliminary stability screen**. It must flag risk; it must not certify stability.

Minimum metrics:

For each compression member or effective unbraced segment:

\[
r_{\min} = \sqrt{\frac{I_{\min}}{A}}
\]

\[
\lambda = \frac{K L_\mathrm{eff}}{r_{\min}}
\]

\[
N_{cr} = \frac{\pi^2 E I_{\min}}{(K L_\mathrm{eff})^2}
\]

\[
\rho = \frac{|N_c|}{N_{cr}}
\]

Use physical unbraced lengths, not merely the 0.4 m FE mesh length.

Recommended exported block:

```json
{
  "stability_screen": {
    "triggered": true,
    "verified": false,
    "metrics": {
      "lambda_max": 142,
      "rho95": 0.31,
      "compression_dominance": 0.57
    },
    "reason": "Compression-dominated shallow arch or gridshell; global instability not checked by the linear solver."
  }
}
```

If triggered, automatic acceptance should be blocked or downgraded to “requires structural engineer review”.

---

## Critical 4 — AS/NZS 1170.2 wind uplift and hold-down are not demonstrated by the whole-frame path

### Evidence

The supplied whole-frame facts show gravity-style panel loading and promotion based on beam-row exceedance. No confirmed whole-frame load case assembles:

- AS/NZS 1170.2 external/internal pressure;
- \(0.9G + W_u\) uplift combination;
- negative support reactions;
- hold-down or base-plate tension;
- connection tension reversal.

### Engineering impact

A roof/frame can pass gravity deflection and still fail under uplift due to:

- support uplift;
- reversed bending;
- cladding suction;
- purlin uplift;
- base anchorage failure;
- bolt or bracket tension.

### Required action

Add a preliminary wind-uplift screen. It must be labelled unverified unless site wind parameters and pressure coefficients come from an external certified wind calculation.

Suggested input block:

```json
{
  "loads": {
    "wind": {
      "qz_kPa": 1.45,
      "Cpe": -0.9,
      "Cpi": 0.2,
      "combination": "0.9G+Wu",
      "source": "user",
      "verified": false
    }
  }
}
```

Preliminary pressure:

\[
p_\mathrm{net} = q_z(C_{pe} - C_{pi})
\]

Report:

```json
{
  "wind_screen": {
    "combination": "0.9G+Wu",
    "triggered": true,
    "verified": false,
    "net_uplift_kN": 42.7,
    "uplift_supports": ["S1", "S4"],
    "reason": "Net uplift or support tension detected; AS/NZS 1170.2 design and anchorage not verified."
  }
}
```

This is a screen only, not AS/NZS 1170.2 compliance.

---

## High 5 — Panel loads are distributed to perimeter edges, not necessarily to real tributary supports

### Evidence

The panel load path converts projected area load into point loads on panel edges.

### Engineering impact

The total load may be approximately conserved, but member forces can be wrong where:

- sheeting spans one way;
- a large polygon panel crosses interior purlins;
- curved cladding loads ribs continuously rather than through perimeter edges;
- the nearest geometric member is not the real support path.

### Required action

Add explicit load-path metadata:

```json
{
  "panel_load_model": {
    "mode": "edge_lumped",
    "load_path_verified": false,
    "sheeting_span_direction": null,
    "interior_purlins_loaded": false
  }
}
```

Provide selectable load modes:

- one-way sheeting to two nominated support lines;
- two-way distribution;
- perimeter-only;
- user-defined tributary widths;
- imported certified loading.

---

## High 6 — Supports and foundations are idealised, not designed

### Evidence

Support translations are fixed; rotations are generally free.

### Engineering impact

The model can produce acceptable member deflections while relying on unverified:

- horizontal thrust restraint;
- uplift restraint;
- base shear;
- base-plate stiffness;
- footing sliding or overturning resistance;
- foundation settlement assumptions.

This is especially important for arches, domes, portal-like frames, and roof structures under uplift.

### Required action

Export support reactions and flag unverified foundation actions:

```json
{
  "support_assumptions": {
    "translations": "fixed_at_declared_support_points",
    "rotations": "not_fixed_unless_explicitly_modelled",
    "foundation_design_checked": false,
    "hold_down_checked": false
  }
}
```

---

## Medium 7 — 0.4 m mesh has no convergence evidence

### Evidence

The default mesh step is 0.4 m, and no internal convergence probe is shown.

### Engineering impact

A 0.4 m mesh is often adequate for smooth, slender Euler–Bernoulli members, but it can be unreliable for:

- short members;
- tight curvature;
- load points near supports;
- local moment peaks near crossings;
- load edges projected to nearby members.

### Required action

Add an optional or automatic convergence probe:

1. solve at 0.4 m;
2. solve at 0.2 m where work bounds permit;
3. compare governing deflection and stress ratios.

Suggested criteria:

\[
\epsilon_u =
\frac{|u_{0.2}-u_{0.4}|}
{\max(|u_{0.2}|,1\text{ mm})}
\]

\[
\epsilon_\sigma =
\frac{|\sigma_{0.2}-\sigma_{0.4}|}
{\max(|\sigma_{0.2}|,1\text{ MPa})}
\]

Flag if either exceeds 2–5%.

---

## Medium 8 — Torsion modelling is centroidal and limited

### Evidence

The code uses a torsional stiffness approximation and gauges a free torsional datum on straight lines. Loads are applied at model centrelines.

### Corrected interpretation

Reviewer B’s claim that torsion is eliminated for curved or kinked members is rejected. The shown code does not support that.

### Remaining engineering limitation

The model still does not capture:

- load eccentricity from cladding screws or brackets;
- open-section warping torsion;
- local torsion from offset crossings;
- bolt group eccentricity;
- lateral-torsional buckling;
- connection rotational stiffness.

### Required action

Report torsion scope explicitly:

```json
{
  "torsion_model": {
    "type": "centroidal_st_venant",
    "warping_checked": false,
    "load_eccentricity_checked": false,
    "connection_eccentricity_checked": false
  }
}
```

---

## Medium 9 — R62 `footed_hard_ratio = 0.89` is too narrow to be treated as a stability allowance

### Evidence

The 0.89 hard ratio applies only to promoted `prelim-purlin-deflection` rows with `footed_over > 0`.

### Engineering impact

It does not cover:

- beam-passing structures;
- bending rows;
- axial compression;
- global buckling;
- snap-through;
- wind uplift;
- connection stiffness;
- foundation thrust.

### Required action

Keep the 0.89 margin only as a temporary deflection screen. Do not describe it as addressing second-order behaviour. Replace it with the stability screen in Section 4 once implemented.

---

## 5. Required unified disclaimer wording

Replace conflicting wording with the following canonical statement:

> Structural figures are preliminary linear-elastic screening results only. Member lines are idealised as moment-continuous along their own modelled length. Where whole-frame promotion is reported, member crossings are idealised as translationally connected bolted crossings with no rotational continuity between crossing lines. Bolt slip, bolt strength, bearing, eccentricity, welds, base plates, foundations, pinned-joint detailing and connection stiffness have not been checked. Buckling, second-order effects, snap-through, AS/NZS 1170.2 site wind verification and AS 4100 member design are not certified by this software. A licensed structural engineer must design and certify the structure.

This reconciles the two previous statements:

- “moment-resisting” applies only to **continuity along a modelled member line**;
- “bolted crossings” means **translation-tied crossing nodes with released crossing rotations**;
- neither statement verifies connection design.

---

## 6. Required export metadata

Add a single source of truth to every exported `design.json`, and mirror the visible summary in DXF/SVG/schedules.

```json
{
  "structural_assumptions": {
    "version": 1,
    "preliminary": true,
    "member_line_continuity": {
      "bending_rotations": "continuous_along_each_modelled_member_line"
    },
    "crossing_joint_model": {
      "translations": "tied_when_crossing_contact_is_modelled",
      "rotations_between_crossing_lines": "released",
      "connection_strength_checked": false,
      "connection_stiffness_checked": false,
      "bolt_slip_checked": false,
      "bearing_checked": false,
      "eccentricity_checked": false
    },
    "supports": {
      "translations": "fixed_at_declared_support_points",
      "rotations": "not_fixed_unless_explicitly_modelled",
      "foundation_design_checked": false,
      "hold_down_checked": false
    },
    "analysis_scope": {
      "linear_elastic": true,
      "geometric_nonlinearity_checked": false,
      "buckling_checked": false,
      "snap_through_checked": false,
      "AS4100_member_design_checked": false,
      "ASNZS1170_2_site_wind_verified": false,
      "connection_design_checked": false
    },
    "notice": "Preliminary linear-elastic screening only; not a certified structural design."
  }
}
```

For a promoted row:

```json
{
  "id": "prelim-purlin-deflection",
  "reading": "whole-frame",
  "whole_frame": {
    "run": true,
    "mode": "bolted_crossing",
    "crossing_translations": "tied",
    "crossing_rotations": "released_between_lines",
    "mesh_step_m": 0.4,
    "load_mode": "panel_edges",
    "maximum_ratio": 0.534,
    "connection_design_checked": false,
    "foundation_design_checked": false
  }
}
```

For a non-run case:

```json
{
  "whole_frame": {
    "run": false,
    "reason": "promotion_only_gate_not_triggered",
    "note": "Beam-passing rows were not independently validated by the whole-frame model."
  }
}
```

---

## 7. Minimum implementation priorities

### P0 — Must fix before stronger structural claims

1. Replace contradictory joint wording.
2. Export structural assumptions and whole-frame run status.
3. Prevent “accepted” language from implying whole-frame validation when the solver did not run.
4. Add explicit “connection design not checked” and “foundation design not checked” statements.
5. Add preliminary wind uplift and stability flags, even if conservative.

### P1 — Engineering robustness

1. Add mesh convergence probe.
2. Add selectable panel load-path models.
3. Export support reactions, including uplift and horizontal thrust.
4. Add compression slenderness and Euler-utilisation screening.

### P2 — Model improvements

1. Connection stiffness/slip sensitivity.
2. Eccentric load application.
3. Warping torsion for open sections.
4. Geometric stiffness / second-order analysis.
5. Imperfection-sensitive dome/arch warnings.

---

## 8. Rejected or unsupported reviewer claims

The following are not adopted as factual findings:

1. **Reviewer B torsion claim** — rejected. The code does not show torsion being eliminated for curved, kinked, or sloped lines.
2. **Specific numerical examples** such as “racking stiffness over-predicted ≥ 2×”, “dome sensitivity ×1.6”, or particular sway values — rejected unless backed by reproducible models.
3. **Condition-number and pivot-failure claims** — not accepted from the supplied facts.
4. **Changing the R62 hard ratio to 0.8** — not adopted without calibration.
5. **“Member ends are fully fixed throughout”** — too broad. The correct statement is member-line rotational continuity, with crossing rotations released in bolted mode and support rotations generally free.

---

## 9. Disposition of `verify_wholeframe.py`

Reviewer B’s `verify_wholeframe.py` is **not applicable as an independent verifier of the actual `wholeframe.mjs` result** and should not be merged or cited as reproducing Framespec.

Reasons:

- it does not implement the actual `memberContacts` crossing-node logic;
- it does not reproduce the bolted-mode rotation grouping;
- `--rigid` is parsed but not meaningfully used to tie crossing rotations;
- it does not reproduce the panel edge load assembler;
- it does not reproduce the 0.4 m meshing behaviour;
- it assumes a simplified design schema;
- it claims mismatch exit behaviour that the shown code does not implement.

A valid verifier must reproduce the actual topology construction, crossing grouping, support constraints, mesh, and load assembly before comparing displacements or ratios.

---

## 10. Final engineering position

`wholeframe.mjs` is valuable as a preliminary linear elastic screening tool, especially for showing potential load sharing in a connected frame. However, it must be treated as **screening only**.

The real engineering gaps are:

1. promotion-only use;
2. idealised crossing connectivity;
3. missing stability and second-order checks;
4. missing AS/NZS 1170.2 uplift/hold-down screening;
5. simplified panel load paths;
6. unverified supports, foundations and connections.

Until those are addressed, Framespec outputs must clearly state that they are **not structural certification** and require review by a licensed structural engineer.

---

## Cladding Rationalisation & DSTV NC1 / DXF Export Audit (gpt-5.5 + o3 Synthesis)

# Framespec Audit Synthesis  
**Mathematical & Fabrication Audit: Cladding Rationalisation, Mould Reuse & DXF/NC1/Bending Exports**

## Executive verdict

After cross-checking both reviews against the actual code behaviour described, the main engineering risks are real but several reviewer claims are overstated or unsupported.

The highest-impact confirmed issues are:

1. **Signed analytic principal curvature can under-report cold-bend strain.**
2. **AA5005 cold-bend strain limit appears too permissive for the intended process spec.**
3. **`bending.csv` stations are chord-based, not developed-length based.**
4. **NC1 saw-angle/profile semantics are under-specified for shop use.**
5. **Grid and mould-generation paths can crash on even/small grids or panels without valid UVs.**
6. **Mould set-cover and final mould-fit checks use inconsistent sampling/resolution.**
7. **Family-size constraints are reported but not enforced in fabrication output.**

Reviewer line numbers were not carried forward where they were inconsistent or unverifiable. Findings below cite **file/function areas**, not fragile line numbers.

---

## Severity key

| Severity | Meaning |
|---|---|
| **P0** | Can accept materially wrong/unsafe fabrication or cracking risk |
| **P1** | Likely fabrication, classification, or schedule error |
| **P2** | Robustness, numerical, or edge-case failure |
| **P3** | Documentation, interoperability, or low-impact cleanup |

---

## Ranked confirmed findings

### 1. P0 — Signed analytic principal curvature can erase bending strain

**Area:** `measure.ts` — `surfaceCurvature()`, `gridBendStrain()` / `bendStrain()`; used by `plan.ts` cold-bent classification.

**Confirmed behaviour:**  
The grid-based curvature path uses absolute curvature, but the analytic surface-curvature path takes the maximum principal curvature value without applying `Math.abs()`.

**Why this matters:**  
If the surface API returns signed principal curvature, a concave cylindrical panel can report negative `k_max_per_m`. The code may then keep `kappa = 0` or a smaller positive value, causing:

```ts
bendStrain = thickness * kappa / 2
```

to under-report or even erase outer-fibre bending strain.

**Failing scenario:**  
For a 3 mm sheet on a concave cylindrical surface with:

```text
k_max_per_m = -2.0
```

true bending strain is:

```text
0.003 * 2 / 2 = 0.003
```

but the stored `kappa` can remain `0`, allowing an unbuildable cold-bent panel to pass.

**Required fix:**

```ts
kappa = Math.max(kappa, Math.abs(c.k_max_per_m));
```

Also document whether the surface API returns signed or unsigned curvature. Prefer an explicit API field such as `k_abs_max_per_m`.

---

### 2. P0 — AA5005 cold-bend strain limit appears too permissive

**Area:** `limits.json` / `limitsOf()`; used by `plan.ts` process classification.

**Confirmed behaviour:**  
Cold-bent process acceptability is driven directly by the configured process strain limit. The reviewed configuration uses approximately:

```text
cold-bent strain limit = 0.002
```

**Engineering issue:**  
For the intended AA5005 cold-bending process, the stated practical limit is closer to:

```text
0.0015–0.0016
```

If that is the governing project/process limit, `0.002` is materially too permissive.

For sheet thickness `s = 3 mm`:

```text
R_min = s / (2 * strain_limit)
```

| Strain limit | Minimum radius |
|---:|---:|
| `0.0020` | `0.75 m` |
| `0.0016` | `0.9375 m` |
| `0.0015` | `1.00 m` |

Panels between roughly `0.75 m` and `1.0 m` radius may therefore be accepted even though they exceed the intended forming limit.

**Required fix:**

- Replace the global cold-bent AA5005 limit with a material/temper/process-specific value.
- Store provenance in the limits file.
- Consider a warning band, for example:

```text
0.0015 < strain <= 0.0020
```

until final supplier data is locked.

**Qualification:**  
Reviewer B’s standards justification was not accepted as written; however, the engineering issue is real if Framespec’s actual AA5005 forming limit is `0.0015–0.0016`.

---

### 3. P0/P1 — `bending.csv` stationing uses endpoint chord, not developed centreline length

**Area:** `bend-nc1.ts` — bending table export.

**Confirmed behaviour:**  
Bending stations are measured along the straight chord from first centreline point to last centreline point. Offsets are interpolated by projection onto that chord.

**Why this matters:**  
Bending fabrication usually requires stationing along developed centreline length, not endpoint chord length.

**Failing scenario:**  
For a 90° arc with radius `1000 mm`:

```text
developed length = πR/2 ≈ 1570.8 mm
endpoint chord   ≈ 1414.2 mm
```

The exported table stops at the chord length and distributes intermediate stations incorrectly. For S-curves or arcs over 180°, chord projection may be non-monotone and can select the wrong segment.

**Required fix:**

Use cumulative polyline/developed length:

```ts
const cum = [0];

for (let i = 1; i < pts.length; i++) {
  cum.push(cum[i - 1] + len(sub(pts[i], pts[i - 1])));
}
```

Then interpolate by `cum` distance, not by chord projection.

If `cut.length_mm` is authoritative, validate it against the cumulative centreline length and report discrepancies.

---

### 4. P1 — NC1 saw-angle mapping is under-specified and likely unsafe for direct machine use

**Area:** `bend-nc1.ts` — DSTV/NC1 header generation.

**Confirmed behaviour:**  
The code emits saw-angle deviation fields using a simple `90 - angle_deg` style calculation and sets other deviation fields to zero.

**Why this matters:**  
DSTV saw deviations depend on:

- member coordinate axes,
- start/end convention,
- cut-plane normal,
- machine dialect,
- whether the deviation is viewed from positive or negative member axis.

A single unsigned formula for both ends is not sufficient.

**Failing scenario:**  
A member with opposite-handed mitres at start and end can be exported with the same sign convention at both ends, causing one cut to be mirrored.

**Required fix:**

- Define the exact DSTV dialect and local member axes.
- Map actual cut-plane normals into the four relevant DSTV saw-deviation fields.
- Add golden-file NC1 tests against known accepted machine examples.

**Rejected part of Reviewer B claim:**  
The proposed one-line replacement with `-angle_deg` is not accepted as a general fix. The sign convention must be derived from the actual DSTV dialect and member coordinate frame.

---

### 5. P1 — NC1 profile dimensions for I-sections are suspect; root radius omitted

**Area:** `bend-nc1.ts` — profile mapping.

**Confirmed behaviour:**  
I-section profile dimensions are emitted in an order equivalent to:

```text
[d, bf, tf, tw, 0]
```

The fifth value is written as `0`.

**Why this matters:**  
Many DSTV consumers expect I-section dimensions in the form:

```text
height, width, web_thickness, flange_thickness, root_radius
```

If `tf` and `tw` are swapped relative to the target dialect, the imported profile is wrong. Omitting root radius can also break catalogue matching.

**Required fix:**

- Confirm target DSTV dialect.
- For common `h,b,s,t,r` ordering, emit:

```text
[d_mm, bf_mm, tw_mm, tf_mm, r_mm]
```

- Populate root radius from the catalogue where available.
- Extend profile mapping only for section types Framespec intends to support.

**Qualification:**  
Reviewer B’s claim that unsupported profiles are “silently” dropped is only valid if the manifest does not clearly expose `omitted[]`. The coverage gap is real; the “silent” part depends on downstream reporting.

---

### 6. P1 — NC1 files are header/preliminary blanks, not complete shop NC

**Area:** `bend-nc1.ts` — NC1 export.

**Confirmed behaviour:**  
The NC1 export writes basic header/blank information and explicitly does not emit complete operation blocks such as holes, copes, slots, or full contours.

**Why this matters:**  
A `.nc1` file can be treated by shops as machine-ready. If bolt holes or copes exist elsewhere in the model but are not emitted, downstream fabrication may produce clean blanks.

**Required fix:**

Either:

1. Rename/flag these as preliminary blank files, e.g.

```text
*.blank.nc1
```

and add a prominent warning:

```text
NOT FOR DIRECT MACHINE CUTTING — BLANK HEADER ONLY
```

or:

2. Emit proper operation blocks from the authoritative part geometry.

**Rejected part of Reviewer B claim:**  
It is not correct to blindly insert dummy `AK`/`BO` blocks. `BO` is not a mandatory empty placeholder for “no holes”, and invalid dummy operations may be worse than an honest preliminary export.

---

### 7. P1 — Even-size or too-small grids can crash or mis-measure

**Area:** `plan.ts` — `frameOf()`; `measure.ts` — grid normal/flatness/curvature routines.

**Confirmed behaviour:**  
Several algorithms assume:

```text
square grid
odd grid dimension
dimension >= 3
centre node exists at (n - 1) / 2
```

but validation only checks squareness in some paths.

**Failing scenarios:**

- A `4 x 4` grid gives centre index:

```text
(4 - 1) / 2 = 1.5
```

which is not a valid array index.

- A `2 x 2` grid entering flatness/normal logic can request neighbours that do not exist.

**Required fix:**

Introduce strict grid validation before rationalisation:

```ts
function validPanelGrid(g: Vec3[][]): boolean {
  return (
    Array.isArray(g) &&
    g.length >= 3 &&
    g.length % 2 === 1 &&
    g.every(row => row.length === g.length)
  );
}
```

If even grids must be supported, centre/frame logic must be interpolation-based rather than centre-node-based.

---

### 8. P1 — Mould generation dereferences `uv` unsafely

**Area:** `plan.ts` — mould creation.

**Confirmed behaviour:**  
Panels can reach the moulded path using their own recorded grid, but mould construction later destructures `lead.uv!` unconditionally.

**Why this matters:**  
Imported panels, cage-derived panels, non-patch surfaces, or panels with missing/invalid UVs may classify as moulded and then crash during mould creation.

**Required fix:**

Branch explicitly:

```ts
if (lead.uv) {
  // build mould from design surface patch
} else {
  // fit mould directly from recorded grid
  // or mark as unresolved/unformable for moulded manufacture
}
```

Do not rely on non-null assertion for fabrication-critical data.

---

### 9. P1 — Mould cover compatibility and final fit use inconsistent geometry

**Area:** `cover.ts`; `plan.ts`; `mould.ts`.

**Confirmed behaviour:**  
Mould family cover can be decided on sampled grids, while final pose and worst-fit checks may use recorded grids or a different resolution.

**Why this matters:**  
A panel can be accepted into a mould family based on a coarse `5 x 5` or sampled representation, then exceed tolerance on the actual recorded `9 x 9` or denser grid.

**Required fix:**

- Use the same grid source and resolution for:
  - set-cover compatibility,
  - pose fitting,
  - mould construction,
  - final worst-fit.
- Prefer recorded grid if present.
- Otherwise resample at a resolution tied to curvature and tolerance.
- Add a final acceptance gate:

```text
if worst_fit_mm > mould_fit_tolerance:
    remove assignment or mark non-fabricable
```

---

### 10. P1 — Minimum mould family size is reported but not enforced in output

**Area:** `cover.ts`; `plan.ts` report/export stage.

**Confirmed behaviour:**  
Panels may remain exported as:

```text
process = moulded
mould = M1
```

even when the mould family size is below `min_family` and the report marks the family unformable.

**Why this matters:**  
This creates contradictory fabrication output. The shop schedule can still show a mould assignment that the report says should not be used.

**Required fix:**

If a family fails `min_family`, then either:

- remove the mould assignment,
- set process to unresolved/non-fabricable,
- or emit the mould only under an explicit override flag.

Never emit normal fabrication instructions for a family that failed the minimum-family rule.

---

### 11. P1/P2 — Mould closest-point projection is not globally robust

**Area:** `mould.ts` — closest-point search / projection.

**Confirmed behaviour:**  
Closest-point projection uses a finite seed grid and local refinement. It is not a certified global nearest-point search.

**Why this matters:**  
On corrugated, saddle, or highly wavy mould patches, local Newton/Gauss refinement can converge to the wrong basin. This can under-report or over-report `worst_fit_mm`.

**Required fix:**

- Increase/adapt seed density.
- Refine all seeds within a distance margin of the current best, not just a fixed small number.
- Add line search or accept-only-if-distance-decreases logic.
- Report projection convergence diagnostics.

**Qualification:**  
Reviewer B’s specific “border divergence causes 20–30 mm spikes” claim was not accepted as a proven code fact. The real issue is broader: the search is local, not globally guaranteed.

---

### 12. P2 — Degenerate lattices can propagate `NaN`/`Infinity` into strain classification

**Area:** `measure.ts` — membrane reach, curvature, bend-strain routines.

**Confirmed behaviour:**  
The strain math is dimensionally sound for valid grids, but degenerate grids can produce non-finite values through:

- coincident points,
- collinear centre rows,
- zero-length cross products,
- singular curvature fits,
- invalid geodesic-curvature terms.

**Why this matters:**  
`NaN` or `Infinity` can propagate into ratios and classification. Depending on comparison behaviour, this can produce false rejection, false acceptance, or a crash.

**Required fix:**

- Validate lattice spacing and finite coordinates before measuring.
- Make `unit()` failure explicit.
- Treat invalid curvature as an invalid panel measurement, not silently as zero.
- For geodesic-curvature strip terms only, a safe fallback is reasonable:

```ts
const safeStrip = (y: number, g: number) =>
  Number.isFinite(g) ? strip(y, g) : Infinity;
```

**Rejected part of Reviewer B claim:**  
The proposed blanket fix:

```ts
if (!Number.isFinite(K)) return 0;
```

is not safe. A non-finite curvature from malformed data should not automatically become a flat, formable panel.

---

### 13. P2 — Machine envelope dimensions need positive finite validation

**Area:** process limits / envelope checks.

**Confirmed behaviour:**  
Envelope ratios divide by process envelope dimensions.

**Failing scenario:**  
If a limits entry has:

```text
depth_m = 0
```

or a missing/non-finite dimension, the ratio becomes `Infinity` or `NaN`.

**Required fix:**

Validate process limits on load:

```ts
length_m > 0
width_m  > 0
depth_m  > 0
```

unless a process has a deliberately special flat-depth rule, in which case encode that explicitly.

---

### 14. P2 — Bending export frame degenerates for zero chord or bad bend-plane normal

**Area:** `bend-nc1.ts` — bending coordinate frame.

**Confirmed behaviour:**  
The bending table frame is derived from:

```text
along = unit(end - start)
side  = unit(cross(bendPlaneNormal, along))
```

**Failing scenarios:**

- first and last centreline points coincide,
- near-closed member,
- bend-plane normal is parallel to the endpoint chord.

These produce zero-length vectors and `NaN` offsets.

**Required fix:**

- Detect degenerate endpoint chord.
- Derive the frame from the first non-collinear centreline segments where possible.
- Otherwise omit the bending table with a clear warning.

---

### 15. P2 — DXF/pattern joint allowance contract is inconsistent

**Area:** `dxf.ts` pattern generation; `parts.ts` operation basis text.

**Confirmed behaviour:**  
Cone patterns visibly use `joint_m`, while rectangular/flat/cylindrical patterns do not visibly apply it, despite operation text implying joint allowance is included.

**Why this matters:**  
If stored developed dimensions are centreline or nominal dimensions, blanks may be oversized or undersized relative to the intended joint allowance.

**Required fix:**

Clarify the data contract:

- If dimensions already include joint allowance, update comments/report wording.
- If not, apply `joint_m` consistently across all pattern types.

---

### 16. P2/P3 — DXF output has correct units/closure but limited CAM semantics

**Area:** `dxf.ts`.

**Confirmed correct behaviour:**

- `$INSUNITS = 4` declares millimetres.
- `$MEASUREMENT = 1` declares metric.
- Closed polyline flags are set.
- The first vertex does not need to be repeated for valid closed DXF polylines.

**Limitations:**

- No kerf/compensation convention.
- No lead-ins/tabs.
- No inside/outside layer separation.
- No guaranteed orientation convention for external contours versus holes.

**Required fix:**

Add target-shop CAM conventions, for example:

```text
CUT_OUTER
CUT_INNER
ETCH_TEXT
NOTICE
```

Optionally normalise external contours clockwise/counter-clockwise according to the chosen CAM standard.

**Rejected part of Reviewer B claim:**  
Repeating the first vertex is not required by DXF when the closed flag is set. It may be a target-specific workaround, but it is not a general correctness bug.

---

### 17. P3 — B-spline basis endpoint handling is approximate

**Area:** `mould.ts` — B-spline basis evaluation.

**Confirmed behaviour:**  
The basis clamps `t = 1` to slightly less than `1`.

**Why this matters:**  
The error is tiny, but strict regression tests or micron-level comparisons at mould edges may see a discrepancy.

**Required fix:**

Special-case the endpoint:

```ts
if (t === 1) {
  return lastBasisCoefficientExactly;
}
```

---

## Claims rejected or materially qualified

| Reviewer claim | Decision | Reason |
|---|---|---|
| Co-planar grids become `Infinity` curvature and should return zero strain | **Rejected as stated** | A valid co-planar square grid should measure as zero curvature. Non-finite curvature usually indicates malformed or degenerate data and should not silently become formable. |
| Reach calculation is wrong because it does not use “great-circle” distance | **Rejected** | The code uses sampled surface/polyline distances. “Great-circle” is not the relevant correction for arbitrary panels. No clear failing proof was given. |
| Bend-radius report double-uses thickness | **Rejected / not confirmed** | If `f.bend = sκ/2`, then recovering radius as `s/(2f.bend)` is correct. No confirmed code defect here. |
| `gridFit()` definitely accepts `det(R) < 0` reflections | **Not accepted as confirmed** | The reviewed evidence did not prove the implementation allows improper rotations. However, Framespec should explicitly test/enforce `det(R)=+1` and record orientation/handedness policy. |
| Add midpoint chords to `chordSignature()` to prevent needless moulds | **Rejected as a correctness issue** | The chord signature is only a necessary prefilter. Collisions merely allow a candidate to proceed to `gridFit()`; they do not by themselves force an incorrect mould. |
| Insert dummy `AK` and `BO` blocks into NC1 | **Rejected as a fix** | The real issue is preliminary/header-only NC1. Dummy operation blocks can be invalid. Implement real operation blocks or mark files as blank/preliminary. |
| Replace saw-angle formula with simple negative angle | **Rejected as a general fix** | Saw-angle sign must be mapped from actual cut-plane normals and the chosen DSTV dialect. |
| Repeat first DXF vertex because closed flag is insufficient | **Rejected as a general bug** | Closed DXF polylines are valid without repeating the first point. This may be a target-specific compatibility option only. |

---

## Confirmed correct or mostly correct behaviours

### Membrane strain model

The membrane strain expression is dimensionally correct for valid inputs:

```text
strain ≈ |K| * min(r² / 6, strip bounds)
```

The Gaussian curvature magnitude is handled appropriately in the reviewed paths. The main risk is not the formula itself but invalid lattice geometry producing non-finite intermediate values.

### Bending strain model

The bending strain formula is correct:

```text
ε = sκ / 2
```

The defect is specifically the missing absolute value on analytic signed principal curvature.

### DXF units and closure

DXF units and closure flags are correctly emitted. CAM-readiness limitations remain, but the base DXF closure/unit implementation is not wrong.

### Chord signature as prefilter

`chordSignature()` should be treated only as a cheap reject filter. It is not, and should not be documented as, a sufficient proof of mould compatibility.

---

## Priority implementation plan

### Immediate blockers

1. Apply `Math.abs()` to analytic principal curvature.
2. Confirm and correct AA5005/process strain limits.
3. Change `bending.csv` stationing to developed centreline length.
4. Define NC1 DSTV dialect and correct saw/profile mapping.
5. Add grid validation: odd, square, `n >= 3`, finite, non-degenerate.
6. Remove unsafe `lead.uv!` mould-generation assumption.

### Before fabrication release

7. Mark current NC1 as preliminary blank export unless full operation blocks are implemented.
8. Enforce `min_family` in exported schedule, not only in reports.
9. Use consistent geometry/resolution for mould cover, pose, and final fit.
10. Add final mould-fit acceptance gate.
11. Harden closest-point projection and report convergence failures.

### Interoperability and cleanup

12. Validate process envelope limits on load.
13. Add bending-frame degeneracy checks.
14. Clarify/apply joint allowance consistently.
15. Add CAM layer/orientation conventions to DXF.
16. Add determinant/handedness tests for `gridFit()` and mould placement.
17. Special-case B-spline endpoint evaluation.

---

## Supplementary Performance Cross-Examination (gpt-5.5 + o3 Synthesis)

# Framespec Performance Audit Synthesis  
**Scope:** `brief_set` slow cases — cage pavilion ~27.5s, formfind shell ~46.5s, plus scoring/steering behavior.

## Executive Conclusion

The credible performance problem is **not one isolated loop**. It is a stack of repeated expensive geometry evaluations:

1. `massing.plan.search()` can evaluate several candidate massings.
2. Each evaluation materializes expensive cage/formfind geometry.
3. The accepted geometry is then rebuilt again by `buildDoc`.
4. `scoreDesign` performs additional expensive geometry/surface checks.
5. `steering.suggestion()` may run additional build-and-score trials, especially for frame-spacing suggestions.

The highest-impact fixes are therefore to **avoid redundant full evaluations first**, then optimize the genuine hot loops inside measurement/opening checks.

All exact per-file timings, percentage breakdowns, and most line numbers in the two reviews should be treated as non-authoritative unless reproduced by a current profiler trace. Reviewer B in particular invents several specifics that do not follow from the code facts.

---

## Confirmed Code Facts

These are the facts that survive cross-examination.

### 1. Massing search repeatedly builds expensive geometry

`massing.plan.search()` evaluates multiple candidate plans. During evaluation, raw cage/formfind definitions are materialized into full geometry, e.g. cage massing is rebuilt through the cage API.

For cage briefs, this means multiple calls equivalent to:

```ts
raw.kind === 'cage'
  ? { ...raw, cage: get('cage').api.cage(raw) }
  : ...
```

For formfind briefs, the same pattern applies to the formfinding build path.

This is a major cause of the observed wall time.

---

### 2. The final accepted massing is rebuilt again downstream

After search accepts a candidate, `buildDoc` does not reuse the fully evaluated geometry/measurement from the winning search evaluation. It reconstructs the same expensive geometry path again.

That is a real, high-impact duplicate computation.

---

### 3. `measure()` performs several full-geometry passes

The measurement path builds a skin/model, rasterizes geometry, computes floor integration, and then performs opening checks.

Representative structure:

```ts
const model = skin(doc, get, 0)
const sampled = raster(geometry.triangles, h)
const integrated = floor(model.triangles, h)
```

This means every massing evaluation can walk the full triangle set multiple times before scoring even begins.

---

### 4. Non-exact measurement injects unasked wall openings

In non-exact measurement, the code adds four synthetic side-door checks:

```ts
if (!exact) {
  for (const side of ['n', 'e', 's', 'w']) {
    all.push({ id: `unasked-${side}`, kind: 'door', side });
  }
}
```

Therefore a brief with three requested wall openings can cause seven wall-opening clearance searches:

```text
3 requested openings
+ 4 unasked side-door probes
= 7 mesh opening checks
```

This is real and important.

---

### 5. `meshOpenings` is a genuine hot loop

`meshOpenings` does work proportional to:

```text
openings × candidates × nearby-triangles × clipping/band tests
```

The expensive pattern is:

1. Generate wall candidates.
2. Filter/select nearby triangles.
3. For each candidate, clip/test triangles against the opening window.

This is one of the most credible local optimization targets.

---

### 6. `sectionPeaks` can be recomputed redundantly

For requested openings, measurement computes section information using something equivalent to:

```ts
const section = sectionPeaks(model.triangles, angle, 2048);
```

If multiple requested openings share the same section angle/side, this recomputes identical data inside one measurement call.

This is a safe medium-impact cache opportunity.

---

### 7. Scoring and steering can multiply the cost

`scoreDesign` performs additional geometry/surface/member checks after the document is built.

`steering.suggestion()` may then try one or more candidate changes, such as reducing frame spacing, which can trigger additional full `buildDoc + scoreDesign` cycles.

Those trials are only useful if the failing/limiting score row is actually affected by frame spacing. If the limiting issue is opening clearance, site fit, massing, headroom, access, or another non-frame-spacing constraint, running frame-spacing trials is wasted.

---

## Rejected or Downgraded Claims

### Rejected from Reviewer B

The following claims are not reliable against the actual code/facts provided:

| Claim | Verdict | Reason |
|---|---:|---|
| Exact timing table such as “15.8s in `measure.ts`, 7.4s in `openings.ts`, 25.1s in formfind build” | Rejected | No profiler trace is provided. These are invented-looking precision numbers. |
| Fixed “2048 × 2048 Z-buffer grid” for the main raster path | Rejected | The only confirmed fixed 2048 value is associated with `sectionPeaks`, not necessarily the main raster grid. |
| “Raster is executed once for geometry and once again for formRaster, then a third time inside sky” | Rejected / unproven | The confirmed structure is `raster(...)` plus `floor(...)`; identical repeated raster calls are not established. |
| “Formfind is 40 × 40 grid, 200 iterations, dt 0.05” | Rejected | The relevant source was not shown; do not use as fact. |
| “Cage refine walks exactly 1,648 faces and allocates 3 arrays per face” | Rejected | Unsubstantiated and likely case-specific. |
| Global `gridCache` keyed by `spec_hash` as a safe byte-exact fix | Rejected | Cache key is incomplete unless it includes exact triangles, resolution, options, and mutation semantics. A global cache also risks stale/memory behavior. |
| Coarse-then-refine search is byte-exact | Rejected | If coarse measurement influences search/refinement decisions, final selected massing can change. Not safe without a proof of monotonic equivalence. |
| “Lazy sky/door auto-injection” by skipping unasked openings | Rejected | The synthetic side-door checks are part of current clearance/fault behavior. Skipping them changes behavior. |
| “Reuse previous plan in steering because previous brief matches” | Rejected / unproven | The stated existing mechanism is not established. |
| “Cards cache is keyed by profile but not frame spacing” | Rejected / unproven | No code fact supports this. |
| Expected wins such as “27.5s → 9–11s” and “46.5s → 15–18s” | Rejected as estimates | Directionally possible, but not validated. |

### Downgraded from Reviewer A

Reviewer A’s diagnosis is mostly directionally credible, but these points should be treated carefully:

| Claim | Verdict | Reason |
|---|---:|---|
| Exact line numbers | Downgraded | Do not rely on them; refer to symbols/functions instead. |
| `point()` should replace `jet().p` everywhere derivatives are unused | Conditional | Good micro-optimization only at verified call sites where derivatives are truly unused. |
| Cache cage limit masks | Conditional | Plausible, but needs confirmation of repeated mask construction and correct cache key. |
| Single-flight caches for cage/formfind | Accepted with constraints | Must be per-request or explicitly bounded, keyed by full immutable input, and clone/freeze outputs if consumers mutate. |

---

## Ranked Findings by Engineering Impact

## P0 — Avoid useless steering trials

### Problem

`steering.suggestion()` can run additional `buildDoc + scoreDesign` trials for changes such as reducing frame spacing.

If the limiting failure is not affected by frame spacing, these trials cannot improve the result and only add full geometry/scoring cost.

### Fix

Attach or infer dependency metadata for score rows.

Example concept:

```ts
type DesignVariable =
  | 'frame.spacing'
  | 'frame.section'
  | 'massing'
  | 'openings'
  | 'site'
  | 'roof'
  | 'panels';

type ScoreRow = {
  id: string;
  status: 'pass' | 'warn' | 'fail';
  value: number;
  limit?: number;
  affectedBy?: DesignVariable[];
};
```

Then gate frame-spacing trials:

```ts
function canFrameSpacingHelp(rows: ScoreRow[]): boolean {
  return rows.some(row =>
    row.status !== 'pass' &&
    row.affectedBy?.includes('frame.spacing')
  );
}

if (!canFrameSpacingHelp(score.rows)) {
  return noFrameSpacingTrialSuggestion();
}
```

### Expected impact

High when steering currently runs one or two full trials. This can remove entire duplicate build-and-score passes.

### Risk

Low if row dependency metadata is correct. The optimization should only skip a trial when the failing rows are known not to depend on frame spacing.

---

## P1 — Reuse the winning massing evaluation in `buildDoc`

### Problem

The winning massing from `plan.search()` has already built expensive cage/formfind geometry and measurement products. `buildDoc` currently rebuilds them.

### Fix

Return the winning evaluated massing from search and thread it into document construction.

Conceptual shape:

```ts
type PlanSearchResult = {
  plan: Plan;
  evaluated: EvaluatedMassing;
  measured: MeasuredMassing;
};
```

Then:

```ts
const result = search(...);
const doc = buildDoc(spec, registry, {
  evaluatedMassing: result.evaluated,
  measuredMassing: result.measured,
});
```

If public API shape must remain stable, attach this as a non-enumerable request-local side channel rather than serializing it into output.

### Requirements

- Cache key must include the exact raw massing input and options.
- Reused geometry must be immutable or defensively cloned.
- Public JSON output must remain unchanged.
- No cross-module static import is needed if this is threaded through existing registry/context APIs.

### Expected impact

High. Saves at least one full rebuild of the accepted cage/formfind geometry.

---

## P2 — Add request-local single-flight caches for cage/formfind products

### Problem

During one `brief_set` call, the same raw cage/formfind input can be evaluated more than once through search, build, scoring, or steering.

### Fix

Use a request-local cache, not a process-global cache.

Example concept:

```ts
type RequestCache = {
  cage: Map<string, CageResult>;
  formfind: Map<string, FormfindResult>;
};
```

Key by a stable serialization of the exact raw input plus relevant options:

```ts
const key = stableKey({
  kind: raw.kind,
  raw,
  options,
});
```

Then:

```ts
function buildCageCached(raw, get, cache: RequestCache) {
  const key = stableKey(raw);

  const hit = cache.cage.get(key);
  if (hit) return cloneIfMutable(hit);

  const built = get('cage').api.cage(raw);
  cache.cage.set(key, freezeOrClone(built));
  return cloneIfMutable(built);
}
```

### Requirements

- Request-local or explicitly bounded.
- Complete key.
- Mutation-safe.
- Deterministic.
- No dependency on wall-clock, object identity, or global state.

### Expected impact

High in repeated-evaluation cases, especially formfind.

---

## P3 — Optimize `meshOpenings` without changing candidate order or math

### Problem

`meshOpenings` repeatedly scans candidates and triangles, then performs expensive clipping/band checks.

Current shape is effectively:

```ts
for (const opening of openings) {
  const candidates = generateCandidates(...);
  const near = triangles.filter(...);

  for (const candidate of candidates) {
    for (const triangle of near) {
      const poly = clip(...);
      const pz = band(...);
      const px = band(...);
      ...
    }
  }
}
```

With three requested openings plus four synthetic side-door probes, this can become a dominant cost.

### Safe optimization

Preserve output by keeping:

- same candidate enumeration order,
- same triangle order within each candidate,
- same clipping code,
- same floating-point operation order inside final tests.

Only add exact rejection before expensive clipping.

Recommended approach:

1. Precompute triangle bounding boxes once per `meshOpenings` call.
2. Bucket triangles by side/axis range.
3. For each opening candidate, select only triangles whose bounding box intersects the candidate window and required vertical range.
4. Iterate selected triangles in original triangle order.

Pseudo-structure:

```ts
const indexed = triangles.map((tri, index) => ({
  index,
  tri,
  bbox: bboxOfTriangle(tri),
}));

for (const opening of openings) {
  const candidates = generateCandidatesInExistingOrder(opening, raster);

  for (const candidate of candidates) {
    const candidateBox = bboxOfCandidate(candidate);

    const near = indexed
      .filter(item => bboxIntersects(item.bbox, candidateBox))
      .sort((a, b) => a.index - b.index);

    for (const item of near) {
      // Existing exact clipping/band logic unchanged.
      testTriangleAgainstCandidate(item.tri, candidate);
    }
  }
}
```

### Do not do

Do not replace exact clipping with approximate row checks unless the output differences are explicitly accepted.

### Expected impact

High for opening-heavy cage/formfind briefs.

---

## P4 — Cache `sectionPeaks` per measurement by section angle

### Problem

`sectionPeaks(model.triangles, angle, 2048)` can be recomputed for multiple requested openings with the same angle/side.

### Fix

Inside one `measure()` call:

```ts
const sectionCache = new Map<number, ReturnType<typeof sectionPeaks>>();

function getSection(angle: number) {
  let section = sectionCache.get(angle);
  if (!section) {
    section = sectionPeaks(model.triangles, angle, 2048);
    sectionCache.set(angle, section);
  }
  return section;
}
```

Then replace repeated direct calls with:

```ts
const section = getSection(angle);
```

### Expected impact

Medium. Very safe and easy.

### Risk

Very low. Same inputs, same result, same output.

---

## P5 — Split search-only measurement from report-only measurement

### Problem

Search evaluations may compute data that is only needed for the final report, not for selecting/refining the massing.

### Safe version

Keep the current exact decision-making behavior, but separate:

1. **Search-critical measurement**  
   Only metrics/faults used by `plan.search()` to accept, reject, or refine a candidate.

2. **Final reporting measurement**  
   Full detailed measurement for the accepted winner only.

### Important constraint

Do **not** use approximate/coarse measurement to steer the search unless there is a proof that it cannot change the selected plan.

Reviewer B’s coarse-raster proposal is therefore not accepted as byte-exact.

### Expected impact

Medium to high, depending on how much report-only work currently happens during failed evaluations.

---

## P6 — Cage surface micro-optimizations

These are secondary compared with eliminating whole repeated builds, but still worthwhile after P0–P4.

### Candidate fixes

1. Replace `jet(...).p` with `point(...)` only at verified call sites where derivatives are unused.
2. Cache repeated local one-ring/refinement products inside a surface/cage evaluation context.
3. Cache limit masks if profiling confirms repeated construction.

### Requirements

- Per-surface or per-request cache.
- Full key includes mesh identity/topology and refinement depth.
- No global unbounded maps.
- No change to numerical results.

### Expected impact

Low to medium. Useful after larger duplication is removed.

---

## What Not to Prioritize First

### Do not start with a global raster cache

A global cache such as:

```ts
const gridCache = new Map<string, Raster>();
```

is not a safe first fix unless the key includes:

- exact triangle data,
- raster resolution,
- coordinate transform,
- measurement mode,
- opening/massing options,
- all relevant tolerances.

It also creates memory and invalidation concerns.

Request-local reuse of already-computed measurement products is safer.

---

### Do not skip synthetic side-door checks

The four unasked side-door probes are part of current non-exact measurement behavior. Removing them would change fault detection and possibly plan refinement.

Optimize their implementation; do not silently remove them.

---

### Do not use coarse measurement in the search path without proof

A coarse pre-pass may select a different candidate, trigger different cage refinement, or suppress/open faults differently.

It is acceptable only if used as a conservative early rejection with a proven monotonic guarantee, or if output changes are allowed.

---

## Recommended Implementation Order

1. **Add profiler checkpoints around the real repeated stages**
   - `plan.search` evaluation count
   - cage/formfind build count
   - `measure` count
   - `meshOpenings` count
   - `buildDoc` rebuild count
   - `scoreDesign` count
   - steering trial count

2. **Gate steering trials**
   - Skip frame-spacing candidate builds unless failing rows are spacing-sensitive.

3. **Thread winning evaluated massing into `buildDoc`**
   - Avoid rebuilding accepted cage/formfind geometry.

4. **Introduce request-local cage/formfind cache**
   - Use complete keys and mutation-safe results.

5. **Optimize `meshOpenings` with exact bbox/bucket rejection**
   - Preserve candidate order, triangle order, and exact clipping math.

6. **Cache `sectionPeaks` by angle inside `measure()`**

7. **Only then consider raster-level or cage-surface micro-optimizations**

---

## Expected Directional Impact

Without accepting the reviewers’ invented exact numbers, the likely impact ranking is:

| Fix | Impact | Confidence |
|---|---:|---:|
| Skip irrelevant steering trials | Very high when triggered | High |
| Reuse winning massing in `buildDoc` | High | High |
| Request-local cage/formfind single-flight cache | High | Medium-high |
| Exact pruning inside `meshOpenings` | High for opening-heavy briefs | High |
| Cache `sectionPeaks` per angle | Medium | High |
| Search/report measurement split | Medium to high | Medium |
| Cage `point()`/surface local caches | Low to medium | Medium |

---

## Final Verdict

Reviewer A’s core diagnosis is correct: the dominant issue is **multiplicative recomputation of expensive geometry**, amplified by opening measurement and scoring/steering retries.

Reviewer B correctly points toward raster/opening costs in broad terms, but most of its exact timings, fixed iteration counts, and several proposed patches are not supported by the actual code facts and should not be used as engineering truth.

The best path is:

1. **Stop unnecessary whole-pipeline repeats.**
2. **Reuse the accepted massing geometry.**
3. **Cache expensive cage/formfind products per request.**
4. **Optimize `meshOpenings` exactly, not approximately.**
5. **Apply small safe caches such as `sectionPeaks` by angle.**
