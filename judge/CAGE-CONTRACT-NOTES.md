# Cage contract notes (fs-judge19, 16 Nov 2026)

These notes settle the names that `.agent-work/pkg-fs-mvp/cage-contract.md` left open, and record what the judge's cage document rows read. The strings are exported from `lib/cage.mjs`, and the selftest sentinel `judge19:names` together with the measure cases `cage-face-limit-key-*`, `cage-skylight-kind` and `cage-branch-crease-kind` pin them. The product uses them exactly as written here.

## Settled names

| What | Settled value | Where in `lib/cage.mjs` |
|---|---|---|
| `class` returned by the `cage.vertex` probe (contract section 3, correction 5) | `smooth-regular`, `sharp-regular` or `irregular` | `VERTEX_CLASSES` |
| `class` of an entry in `measurements.irregular.tightest` | the vertex's kind by its number k of sharp edges (boundary or creased): `smooth` for k = 0 (an extraordinary vertex, as the contract's own example in section 5 has it), `dart` for 1, `crease` for 2, `corner` for 3 or more | `IRREGULAR_KINDS`, `irregularKind(k)` |
| Refusal key of the 400-face limit (correction 4) | `extrude` when the input has an `extrude` key, otherwise `divisions`; the message is `design_new.surface.<key>: the cage would hold N faces; keep it to 400 faces` | `faceLimitKey(surface)` |
| Where a document keeps its measurements | the top-level `measurements` block, where a form-found document keeps its own and where fs-cage-core's `design.ts` writes them; the judge falls back to `surface.measurements` | `checks/design/cage-honest.mjs measurementsOf` |

Every entry of `tightest` is an irregular vertex, so its `cage.vertex` class would always read `irregular`. The kind carries the information an agent needs instead, namely whether the vertex is an extraordinary point of a smooth surface or a corner of an opening or crease.

## Definitions the rows apply where the contract was loose

- **Flat sample.** A lattice sample is flat when its smaller principal curvature magnitude is at most 1e-9 per m (`CAGE_FLAT_PER_M`). `flat_samples` counts those samples, and `max_radius_m` is null when there is any. `min_radius_m` is null only when the larger magnitude is flat at every sample. Where the judge reads null, the row also accepts a reported radius of at least 1e9 m.
- **Tightest four.** Irregular vertices are ranked by the smallest of their five approach radii, and ties are broken by vertex index. Since symmetric cages tie exactly, the row accepts any irregular vertex whose smallest radius is within 2 % of the judge's fourth.
- **Approach radius.** The approach radius at step m (2 to 6) is 1 / max |k| at the parameter 2^-m along the diagonal of each incident face from the vertex, taking the smallest over those faces. The trend is `tightening` when the last radius is under half the first, `flattening` when it is over twice the first, and otherwise `steady`.
- **Face groups.** `faces.groups` gives the primitive's lattice per group (box `bottom` and `top` nx x ny, `x0` and `x1` ny x nz, `y0` and `y1` nx x nz; torus `ring` na x nb), whatever was removed. `faces.removed` is the number of faces of the cage before removal minus the number after it.

## What the design rows read

| Row | Reads |
|---|---|
| `cage-inputs` | the recorded inputs, replayed by `buildCage`: 1, or 0 with the refusal message |
| `cage-honest` (critical) | the recorded `surface.cage` against the replay (vertices within 1e-12 m times the scale, face ids, cycles and sharp edges exactly; any difference scores 0), then `closed`, `openings`, `handles`, `faces.count` and `faces.removed` exactly, with `bounds_m`, `cage_bounds_m`, `area_m2` and `volume_m3` within the tolerances of contract section 9, each ramped to 0 at ten times its tolerance |
| `cage-curvature-flagged` | `irregular.count`, `irregular.by_edges`, the `tightest` entries (vertex, edges, class, position, radii, trend), `min_radius_m` and `max_radius_m` |

`opening_loops`, `faces.groups`, `faces.added`, `min_radius_at`, `flat_samples` and `sampling` are not scored in stage 9. The judge computes the first five so that the fixtures show their form.

## How the judge measures (lib/cage.mjs `cageMeasure`)

The judge refines the whole cage twice, so that the lattice (i/4, j/4) of every face is a set of level-2 vertices, and every level-2 face that touches no original irregular vertex is regular and is read through its window. The other level-2 faces are read by local refinement on their own neighbourhood.

- **Area.** Area is computed by 5 x 5 Gauss quadrature on every level-2 face. A second route, quads of limit points at levels 3 and 4 extrapolated at 1/4, agrees to between 5e-7 and 6e-6 relative.
- **Bounds.** Each level-2 face is sampled at 5 x 5 points, and the three best faces for each of the six extremes are then refined by a shrinking pattern search. The box of all level-3 limit points lies inside the result and, where symmetry puts the extremes on lattice points, agrees with it to 4e-15 m. The torus x and z extremes are also checked by hand from the masks.
- **Radii.** Principal curvatures come from the second fundamental form at a corner of an incident level-2 face. Central differences of evaluated points agree to 1e-4 relative.
- **Volume.** Volume is computed by `volumeOf`, as cage-watertight does it: five levels, or four above 100 faces, extrapolated at 1/4.
