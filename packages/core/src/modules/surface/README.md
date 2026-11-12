# Curve and surface geometry

Both module descriptors are plain objects with `api` and `probes`. Initialise the
surface descriptor with `surface.init(get)`, where `get('curve').api` supplies the
curve API. There are no runtime dependencies or imports across module folders.
The structural dependency types are declared locally in `types.ts`.

Call `normalise` at the input boundary, then pass its returned surface to the
geometry API. It copies the profile/control net, expands arch and height-grid
shorthands, and validates finite coordinates, nonzero segments, positive weights
and dimensions. Revolutions require `0 < sweep_deg <= 360` and profile x >= 0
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

Normals follow `dP/du cross dP/dv`. Consequently, reversing a profile or swapping
patch parameters reverses the normal; a normal is not an assertion of which face
of a building is outside. Gaussian curvature retains its sign. `k_max_per_m` is
the largest absolute principal curvature. A smooth sphere pole or planar disk
centre has a removable parameter singularity and uses its limit. A conical tip
or collapsed patch has no unique normal/curvature and those calls throw a short
corrective error. Normalisation does not certify global patch regularity or
exclude self-intersections.

Swept areas integrate each line or arc analytically. Patch area uses composite
Simpson quadrature with at least 96 x 96 cells, aligned to all internal knots.
This is numerical quadrature, not an error bound for extremely distorted nets or
weight ratios. The `analytic` probe argument has no effect.

Summary curvature and minimum radius come from the specified 9 x 9 lattice;
features between samples can have tighter radii. A zero-curvature surface has
`min_radius_m: Infinity` (a JSON consumer should explicitly represent an unbounded
radius, since JSON has no infinity). Swept bounds include analytic extrema in both
profile and sweep. Patch bounds use the positive-weight control hull's bounding
box: they enclose the whole patch and may be wider than its actual extents.

This module reports geometry only; it performs no structural assessment or
certification and introduces no catalogue or fabrication limit values.
