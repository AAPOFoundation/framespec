# Curve and surface geometry

Both module descriptors are plain objects with `api` and `probes`. Initialise the
surface descriptor with `surface.init(get)`, where `get('curve').api` supplies the
curve API. There are no runtime dependencies or imports across module folders.
The structural dependency types are declared locally in `types.ts`.

Every public geometry API call normalises its input, including already normalised
objects, so caller mutations cannot bypass validation. `normalise` also remains
available explicitly. It copies the profile/control net, expands arch and height-grid
shorthands, and validates finite coordinates, nonzero segments, positive weights
and dimensions. Metre coordinates and dimensions must not exceed 1e6 in magnitude.
Revolutions default a missing sweep to 360 degrees, require `0 < sweep_deg <= 360` and profile x >= 0
throughout each arc, including extrema between endpoints. Evaluation requires
parameters in [0, 1]. An isoline's `samples` counts returned points, including its
two endpoints, so it must be an integer >= 2.

Profiles use x-z metre coordinates. Left/right bulges refer to the direction of
travel in that plane; the centre is opposite the bulge. All arcs are minor arcs
(semicircles included). `u` follows cumulative profile length for swept surfaces.
At a segment joint the incoming tangent and curvature are used; at a crease there
is no unique differential normal or curvature. Three-centred arches have tangent
joints, with a curvature discontinuity between haunch and crown.

Patch `u` runs down rows and `v` along rows. Each direction uses the specified
clamped uniform cubic knot vector. Evaluation computes the basis and its first
two analytic derivatives through the Cox-de Boor recurrence. Rational evaluation
uses homogeneous coordinates and quotient-rule derivatives; omitted weights are
1 and explicit weights must be positive. Endpoint derivatives are one-sided.

Normals point to the EXTERIOR side using one constant sign over each surface:

- Extrude and revolve start with the meridian normal `[-tz, tx]` (the radial
  component is rotated by the sweep for revolve). Choose the sign at the exact
  greatest-z profile point to make its z component positive. Equal-height maxima
  within 1e-12 m use the smallest x. If the z component is zero within 1e-12,
  choose the sign away from the rotation axis for revolve, or away from the
  midpoint of the end-to-end profile chord for extrude. If that chord test is
  also zero, as on a straight vertical extrusion, choose +x. Reversing a smooth
  profile and swapping its arc bulges preserves its exterior normals.
- Patch uses `du cross dv`, flipped for the entire surface if its z component
  at (0.5, 0.5) is negative. If that component is zero, retain `du cross dv`.
  Consequently a vertical patch has the parameter-defined orientation.

`k1_per_m >= k2_per_m` are signed principal curvatures with the second fundamental
form `n dot d2P`: an outward sphere has both values negative. `k_max_per_m` is
their largest absolute value. Reorienting a normal reverses both signed values
and preserves Gaussian curvature. A smooth sphere pole or planar disk centre
uses its removable limit. A cone apex has no normal, but its developable limit
has class `single`, Gaussian curvature zero and unbounded circumferential
curvature (`k_max_per_m: Infinity`). A curved, nonsmooth axis point has no such
finite Gaussian-curvature limit and direct curvature evaluation refuses it.

Normalisation rejects zero-area nets, naming coincident control rows (zero-based),
but permits collapsed boundary edges and repeated rows on positive-area patches.
Area detection examines the rational bicubic Jacobian in each knot span, with
32-machine-epsilon angular tolerance for numerically collinear derivatives;
this is not a certificate of global regularity. Profile self-intersections and
undeclared kinks are not checked; the format currently has no crease declaration.

Swept areas integrate each line or arc analytically. Patch area uses composite
Simpson quadrature with at least 96 x 96 cells, aligned to all internal knots.
This is numerical quadrature, not an error bound for extremely distorted nets or
weight ratios. The `analytic` probe argument has no effect.

Summary curvature and minimum radius come from the specified 9 x 9 lattice;
samples with a singular normal are skipped and counted in `singular_samples`.
Other failures retain the `surface.summary` call path. A skipped cone apex does
not make the minimum sampled radius zero; the reported radius covers regular
samples only. A collapsed patch pole is skipped even when a geometric limit
exists, while a swept sphere's smooth pole is evaluated through its limit.
features between samples can have tighter radii. A zero-curvature surface has
`min_radius_m: Infinity` (a JSON consumer should explicitly represent an unbounded
radius, since JSON has no infinity). Swept bounds include analytic extrema in both
profile and sweep. Patch bounds use the positive-weight control hull's bounding
box: they enclose the whole patch and may be wider than its actual extents.

This module reports geometry only; it performs no structural assessment or
certification and introduces no catalogue or fabrication limit values.
