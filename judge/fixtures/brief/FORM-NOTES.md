# M9 and M10 — fs-judge39

The two architecture rows have weight 0 and are noncritical pending the owner's ranking. No existing weight, bar or tolerance changes. `form-words` scores the share of recognised requested words met; unknown words have null verdicts and do not enter the denominator. Both rows are n/a without requested form words; an unknown-only request leaves M9 n/a. The full per-word verdict and values come from `measureForm`; each row reports the values supporting the requested predicates. M10 is explicitly `calibrated: false`: score 1 means its measurements are finite, not that the owner has ranked the proportions as good. An undefined wall silhouette or an invalid brief scores 0.

## Measurement

Curvature is integrated by skin area: analytic profile curvature and azimuthal curvature for swept skins, and first/second fundamental forms by central differences at cell midpoints for patches, fitted formfind patches and cage limit faces. The finite difference stays inside a face, so it does not average across a crease. Principal curvature magnitudes are compared with 0.02/m; the product of their signs determines synclastic area. Synthetic planar-face meshes support the box/lantern tests; analytic HP and BU tests use the same parametric integrator, without a fixture tag in the runtime.

The straight ridge comes from the highest point of each of 200 vertical sections along the longer model-plan extent. Ties on a flat top use the middle of the highest segment. Every contiguous 60% window is tried against a fitted plan line (0.05 m perpendicular allowance) and a constant height (0.05 m either side). This does not treat an inclined ridge as a level ridge. The compass frame still controls plan fill and M10's extents and opening sides.

A native revolve has an exact vertical axis and meridian, hence rotational fit 1. Other skins use a sampled radial profile fit: 0.02 m radial strips, the largest skin-area height cluster within 0.02 m either side, and a bounded deterministic centre search from the plan centre. This is a numerical estimate of the best revolution, with a larger numerical uncertainty than the closed-form native revolve. It is intended for the reachable patch/extrusion/cage recipe path; it is not a global optimisation certificate for arbitrary multiply folded skins. The larger form-only comparison tolerance below is explicit; the requested-word verdict must still agree exactly.

Projected triangles are rasterised onto 384 x 384 cell centres to obtain top height, the union under near-vertical normals, and bounded components of uncovered plan. A ring's handle is such a plan hole, not Euler genus. Thus an open annular roof passes; a hemisphere does not. Lanterns measure the top band's area and outward height drop across its boundary, weighting boundary segments by their lengths. Uncovered/outside neighbours count as failures, never as a drop to a roof. A drop must reach covered skin still above headroom. At a smooth band edge the drop starts at H_max - 0.2 m, not at H_max (the latter incorrectly turns D4 into a lantern).

M10 uses compass extents, maximum height, and 2,048 vertical sections of the orthographic outer silhouette down to the floor. This includes the area beneath an open vault end: merely taking the union of projected skin triangles would give zero area for that end, contradicting M10's semicircle. A skylight has no wall, so its wall share is null. The row reports opening shares by index in `brief.openings` to retain all eight within the 600-byte evidence limit. `measureProportion` returns the map by opening id.

## Error and form-only honesty tolerances

All form values are required when a recognised form is requested; any form values recorded without a request are also checked. Verdicts, the straight-ridge boolean and handle count compare exactly. Unknown-word verdicts compare with null. Other fields use the existing honesty ramp (1 within tolerance, 0 at twice tolerance), with **new form-only tolerances** in `checks.form-words.params`. Existing M1–M8/M11 tolerances are untouched.

The baseline and doubled-resolution runs are retained in `.agent-work/form-convergence.json`. Baseline: patch 128, cage 24 samples per parameter direction, swept profiles 0.5 degrees, line 64 and azimuth 128 samples, plan 384, ridge 200. Doubled: 256, 48, 0.25 degrees, 128, 256, 768 and 400 respectively. All requested recipe and witness verdicts stayed the same.

| Quantity | Largest observed change / error | Comparison tolerance and derivation |
|---|---:|---|
| Ordinary area shares | 0.002605 (V3 projected flat share); Roof double share 0.002473 | 0.006 = more than twice 0.002605 + 0.0005 share rounding |
| Rotational fit | 0.048829 (V3); Free 0.027220; Roof 0.028505; B13-style 0.008086 | 0.1 = more than twice 0.048829 + 0.0005 rounding |
| Lantern drop share | 0.007075 (TR); Roof 0.002679 | 0.02 = more than twice 0.007075 + 0.0005 rounding |
| Courtyard area | 0.011529 m2 (TR) | 0.03 m2 = more than twice 0.011529 + 0.005 m2 rounding |
| Height / sqrt(footprint) | below 0.00002 from existing height/area agreement | 0.001 includes twice that error and 0.0005 rounding |

Additional 2x/4x curvature-sampling runs in `.agent-work/rotation-convergence.json` retain all four tested verdicts; rotational changes shrink to V3 0.026520, Free 0.012345, Roof 0.010330 and B13-style 0.002797. They support the explicitly coarse rotational comparison tolerance, not a narrower unmeasured promise. The exact native revolve never needs that approximation. Dome synclastic area, V3 single area, HP double area, and BX wall/flat/plan shares agree with their closed forms. M10 V3 opening share is 0.13369139 versus 1.89 / (9 pi / 2) = 0.13369015 (error 0.00000124); rise/span and height/length agree to floating-point precision.

## BU correction and other contract integration errors

For the analytic BU roof on [-3,3]^2, z(r) = 3 + 0.3 cos²(pi r) for r < 0.5 m, and z = 3 outside. Its slope is -0.3 pi sin(2 pi r), and its second derivative is -0.6 pi² cos(2 pi r). The principal curvatures are z''/(1+z'²)^(3/2) and z'/(r sqrt(1+z'²)).

Integrate dA = 2 pi r sqrt(1+z'²) dr radially over [0,0.5]. A 100,000-strip midpoint integral gives bump skin 0.9381206435 m2. Total skin is 36 - pi/4 + 0.9381206435 = 36.1527224801 m2. Keeping only radii where **both** principal curvature magnitudes are at least 0.02/m gives double-curved share **0.02563607**. A conservative support-only skin-area upper bound is **0.02594883**. The contract's pi/144 = **0.02181662** uses projected support area over projected total and is not an upper bound on skin-weighted curvature. `form-measures.mjs` independently performs the radial integral and compares it with the general two-dimensional curvature sampler. BU still fails free by a wide margin.

Other findings:

- “A dome with one bump fails rotational fit” is not generally true: a circular bump on a flat roof can be a surface of revolution. It fails dome because too little skin is synclastic. The reachable bicubic local-bump fixtures check that actual predicate; a separate analytic BU case checks the corrected integral.
- Cone's straight meridian gives one zero principal curvature: the recipe is shell yes, dome no. Its full plan hole can also meet the binding ring definition; no surface-genus condition is introduced.
- The record shape checker previously allowed only numbers/null in `form_values` and `proportions`, while the product writes a boolean `straight_ridge` and an `opening_wall_share` object. Both shapes are now recognised in the authorised kernel.
- M10 supplies measures but no bands, and gives no skylight-wall convention. No taste bands are invented; skylights are explicitly unscored for wall share.
- A failed form at weight 0 cannot itself refuse the architecture total. The absurd fixtures also plant a dishonest true verdict; `brief-honest` then refuses them. An honestly recorded false verdict remains reported and unweighted, as the brief requires.

## Fixtures and verification

`build-form.mjs` writes the new documents and adds only M9 fields to the existing V3 and false-area fixture records. Nonclosed recipe records are captured judge measurements, as in the earlier Entrance fixture; the independent closed-form tests are in `form-measures.mjs`. `free-b13` is an independent 30 m2 saddle shell with heights 1.9–3.5 m, styled after B13, not a claim that a complete B13 MCP build was exported. The Free, Cone and Roof fixture surfaces transcribe RECIPES.md exactly.

`form-words.cases.json` and `form-proportion.cases.json` are discovered by selftest section 4c. Honesty cases plant false verdicts, shares, ridge booleans, missing values and unknown-word claims, and pin the tolerance/ramp. The full selftest additionally registers the independent measure cases and requires their aggregate sentinel to pass. The existing absurd-suite mechanism checks the new false-claim documents. No lock reseal is performed by this package.
