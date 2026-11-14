# Cladding rationalisation: the document contract

Decided in package fs-judge9 (ROADMAP stage 8); the product's rationalisation package follows it. The six judge rows `mould-reuse`, `surface-deviation`, `kink-angle`, `divergence`, `panel-formable` and `panel-envelope` read exactly these fields, through `lib/rationalise.mjs`.

## Fields

A design is rationalised when `panels.moulds` is present (an array, even an empty one) or any item of `panels.items` carries `process`. Otherwise all six rows are `n/a` and every existing total is unchanged.

| Field | Form | Meaning |
|---|---|---|
| `panels.items[k].process` | `"flat"`, `"cold-bent"`, `"moulded"` or `"robotic"` | How the panel is formed |
| `panels.items[k].mould` | a mould id, or `null` | The mould the panel is formed on; panels formed on the same mould share its id |
| `panels.items[k].pose` | `[[r11, r12, r13, tx], [r21, r22, r23, ty], [r31, r32, r33, tz]]` | The rigid transform placing the mould's reference shape: world = R x + t, R orthonormal with determinant +1 (to 1e-6) |
| `panels.moulds[m].id` | string | The mould id |
| `panels.moulds[m].shape` | `{ "kind": "patch", "control": [[[x, y, z], ...], ...] }` | The mould's reference shape in its own frame, a bicubic patch in the existing patch form (at least 4 x 4) |
| `panels.moulds[m].tolerance_m` | number > 0 | The placement tolerance the design claims for panels on this mould |

A panel with a `mould`, or with `process: "moulded"`, is on a mould. A panel on a mould is the mould shape, cut to the panel's outline and placed by its pose; that, not the panel's own grid, is what was fabricated. The cut is defined point by point: an outline point x of the panel's grid is carried into the mould frame by the inverse pose, the closest point of the mould shape is taken, and that point placed by the pose is the fabricated point for x (the projection of the panel's outline onto the placed mould, as in Eigensatz et al. 2010). Any other panel with a grid is its own grid. Every panel is expected to carry its square `grid`, as double panels do today.

## Measurements

- **mould-reuse.** Fit: each outline grid point's distance to the placed mould, worst per panel, against the lower of the mould's `tolerance_m` and the profile's `mould_fit_m`. Count: the distinct mould ids the panels use, against the judge's own greedy count G for the same panels plus `floor(mould_margin_share x G)`; a profile with no margin sets no count limit.
- **Greedy weighted set cover.** Candidates: one per moulded double panel, its own grid as the mould shape. Candidate i covers panel j when the best rigid placement of i's grid on j's grid by corresponding grid points (Horn's quaternion fit, best of the eight orientations of a square grid) leaves every point within `mould_fit_m`. Repeatedly choose the candidate with the least `(mould_cost + n x panel_cost) / n`, n its newly covered panels, ties to the candidate whose panel id comes first in JavaScript string order, and remove the panels it covers. With one `mould_cost` for every candidate this is "most newly covered, then lowest id"; the result is deterministic.
- **surface-deviation.** The fabricated panel sampled at the pulled-back outline grid and halfway between (9 x 9 on a 5 x 5 grid), each sample's distance to the design surface, against `cladding.surface_tolerance_m`.
- **kink-angle** and **divergence.** For every border two panels share whole (end points within 1 mm), at each outline grid point of the border: the angle between the two fabricated normals, and the distance between the two fabricated points; the largest per border against `kink_deg` and `divergence_m`.
- **panel-formable.** Per recorded process: offered by the profile; `flat` within the surface tolerance of its best-fit plane; `cold-bent`, `moulded` and `robotic` with membrane strain |K| r^2 / 6 (K the largest Gaussian curvature of a least-squares quadric at the interior grid points, r half the longer corner diagonal) within that process's strain limit; `moulded` on a mould shared by at least `min_family` panels; `robotic` with every local normal within `wall_angle_deg` of the best-fit plane's.
- **panel-envelope.** The fabricated panel boxed in its best-fit plane at in-plane turns of 5 degrees, length and width plus the process's `allowance_m` on each side, depth across the plane, the best box against the process's envelope.

`panel-class-allowed` admits a double panel of a rationalised design whose recorded process the profile offers; the rows above judge whether that process can make it.

## Limits

Every figure is in `thresholds.json` under `rationalise.profiles.<profile id>`, each with `verified: false`: kink 3 degrees and divergence 6 mm (glass practice, Eigensatz et al. 2010), `mould_fit_m` 3 mm (half the divergence), the surface tolerance from the profile (5 mm, owner decision open), strain limits per process, `min_family` (2 for `conventional-2026`, 1 for `robotic-forming`), the ISF wall angle (60 degrees) and the machine envelopes. The product will mirror them in `data/profiles` later; until then the judge reads them only from `thresholds.json`.
