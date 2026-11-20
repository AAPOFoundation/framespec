# Massing

`massing` is discovered by the existing registry. It declares `curve`, `surface`, `cage` and `formfind`; it has no I/O, runtime dependency or MCP surface.

```ts
const massing = reg.get('massing').api;
const plan = massing.plan(brief);
const { profile, surface, frame, panels } = plan;
const doc = buildDoc({ id: 'studio', profile, surface, frame, panels }, reg);
const brief_measured = massing.measure({ ...doc, north_deg: plan.north_deg }, brief);
```

The caller places `brief` and `brief_measured` beside the built document. North is a compass placement, not a rotation of the model. A supplied `brief.north_deg` takes precedence; otherwise `measure` reads `doc.north_deg`, then `doc.brief_measured.north_deg`, then zero. The MCP wiring is deliberately outside this package.

`plan` returns design inputs, the chosen north, evaluation count, measurements and unmet fields. A result that misses a requirement raises `MassingRefusal`; its `closest` property retains those same fields for inspection/export. Fabrication acceptance must still be checked on the built document. The planner does not claim that its geometry-only search certifies fabrication or engineering.

Sizing starts with the contract's witness dimensions and existing frame/panel recipes. Vaults and three-centred shells use exact section widths at the requested headroom. Domes use the annular-sector area formula; the low cap solves its meridian radius. Patches, form-found shells and cages use at most six deterministic evaluations, correcting horizontal scale by usable area and adjusting ordinary cage openings when necessary.

`measure` returns the section 4 record, including unasked openings that pass. Lengths are rounded to millimetres, areas to 0.01 m² and shares to 0.001. `lowest_m` records the below-ground check. The contract does not name the extra M9/M10 record fields: this module uses `form_values` and `proportions`, with dimensioned area fields and dimensionless shares/ratios. Unknown form words have a null verdict.

Swept profiles are split at arc extrema and height crossings. Their projected intervals are unioned, and projections of skin below headroom are subtracted, so lower skins and open crowns do not acquire usable floor. Circle/line intersections also provide the contract's exact end and gap passage formulas.

The general kernel samples the actual skin: 256 cells per patch/form-found direction and 48 per cage-face direction. Extrusions use half-degree profile chords; revolves use one-degree meridian and sweep chords. All floor areas use 10 mm scanline strips in the model frame. Roof passages search both clear extents independently with centres constrained to the usable-floor hull. Wall passage rectangles clip skin triangles along the approach to usable floor, respecting sill and requested side.

Form definitions are ported from the locked judge's M9/M10 measures, without runtime judge imports. Curvature quadrature uses half-degree arc samples, 64 samples per line, 128 per sweep angle, and midpoint derivatives on 128 × 128 patch or 24 × 24 cage-face grids. A 384 × 384 model-frame grid measures the union under near-horizontal skin and counts bounded plan holes. Ridge fitting uses 200 vertical sections; rotation fits the largest skin-area height cluster in each radial bin with four axis-search steps. Lantern drops start at the top-band boundary and are weighted by boundary length. Opening wall proportions use 2048 sections of the outer silhouette down to the floor; skylights record null. These measurements follow geometry, independent of the requested form words. The synthetic `triangles` input remains a measuring-kernel fixture format only.

An optional previous spec lets `plan` retain proportions during partial steering. Raised arches retain their clear width using grounded legs. When an end-door rotation crosses a narrow plot, a vault refit keeps its ridge longer than its span; a tall three-centred section can supply the needed clear width within the plot and height limit. Cages retain their control dimensions and move the requested wall cuts. Stored fabrication rules are retained by the MCP handler. Architecture policy lives in the brief module, consumes this module's measurements through the registry dependency, and never imports the judge.

The cage API supplies construction and topology. Its existing public point probe supplies the surface evaluator; normals and curvature are computed from midpoint derivatives. All access is through the declared dependency. No other module's implementation is imported.

Validation lives in `packages/core/test/massing.test.ts`. It exports the starting witnesses before adjusting them, then builds and measures all 24 planned briefs, checks repeatability, and invokes the locked design judge with the selected profile. Reports and exported documents are retained under `.agent-work/scratch/massing/`. A judge result can be reused only for identical exported bytes, Node version, stack allocation and lock manifest after an intact instrument result. The core test gives the judge a 4 MiB stack for its dense skylight meshes. See the task handoff for the actual acceptance table and unresolved contract issues.
