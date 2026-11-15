# Stage 13 validator report: Framespec at ae7fb4d

**Score: 7.5 / 10. Verdict: the membrane rule of fs-judge16 holds. On 93 synthetic panels (squares, straight and curved strips, rings round a crown of 90 to 270 degrees, saddles, hypars, pole wedges and triangle-like cells) my own flat blanks never needed more than the rule allows, and the smallest margin was 1.05, on a 90 degree pole wedge. The judge now reads knot lines (its ridge under-read fell from 13.2 % to 0.4 %), and the s12 pavilion builds from 0.3 m with 14 moulds and none unformable. Two product faults remain and both let a call do what the product says it will not. First, the product's bending figure still ignores knot lines: it under-reads kappa_max on a knot ridge by up to 13.6 %, so it can call cold-bent a panel the judge rejects. Second, form-found calls run 1.3 to 2.3 times their estimate in the same session where the calibrated rational class runs 1.1 to 1.3 times. Calls estimated at 14 to 16 s, admitted, took 22 to 29 s, and a refusal now spends up to 13 s searching for its remedy. The conventional rational patch refused without a frame still says that no change builds it, while robotic-forming at 0.75 m panel bounds builds it.**

All figures were measured in the pinned worktree at ae7fb4d with Node 25.9. The machine was shared and heavily loaded throughout (load average 9.6 to 16 on 10 cores; Chrome, storage services and other Node processes). Every absolute time below is inflated by that load, so the timing findings rest on ratios measured in the same session, not on the 20 s line. Product runs used my stdio driver (`packages/mcp/src/server.ts`, one server per case, stopped after its case). The membrane checks use my own flat-to-shape maps; the only judge code they share is `membraneLengths` and `stripArea`, the formula under test.

Scratch is in `.agent-work/review-s13/v/`: `drive.mjs` (stdio driver; `HOOK=1` loads `hook.mjs`, which swaps `packages/core/src/budget.ts` for `nobudget.ts`, a copy at ae7fb4d with `overBudget` false and `checkWork` disabled, so a refused call's real time can be measured without changing the repository), `tsum.mjs` (time against the product's own estimate), `membrane-attack.mjs` with `flatten.mjs`, `ridge-judge.mjs`, `probe-ff.mjs`, the case files (`timing.json`, `timing-nb.json`, `casesB.json` to `casesD.json`, `ffbig.json`), logs (`logA-*`, `logB.txt`, `logC.txt`, `logD.txt`, `logM-*`) and `ws/` and `out/` (workspaces, replies).

## Review s12 reproductions rechecked

| s12 # | Case | At ae7fb4d (my measurement) |
|---|---|---|
| 1 | Membrane read as a disc of the half-diagonal | **Fixed.** On my straight strips 0.3 x 2.4 m on spheres of R 1.5 and 3 m the rule now reads 1.50 times my flat blank (s12: 48 times). The pavilion at 0.5 m (176 panels) rebuilds with 28 moulded and 148 cold-bent on 14 moulds and none unformable (s12: 23 moulds, 10 unformable). |
| 2 | Budget refusing calls that finish | **Fixed for the cases s12 named, with a new fault (finding 2).** 0.45, 0.4 and 0.3 m now build (192, 216, 276 panels, 13 to 14 moulds, estimates 14.9, 16.3, 19.3 s). At 0.25 m the refusal is right: estimate 22.1 s, measured 28.5 s with the check off. Its remedy, `set max_width_m to 0.3: 276 panels (from 332), 14 moulds, 19.3 s`, builds exactly those counts. |
| 2 | Remedy chain from 0.22 m | **Partly fixed.** The panel-count cap still answers with an area ratio that was not re-run (`for at most 360 panels (about 1.1x the panel area)`); following it reaches the mould refusal, which then names 0.3 m correctly. Two hops, each fast. |
| 3 | Rational weights 12, 0.75 m bays | **Fixed for frame_set**: it names `robotic-forming forms 129 panels, 0 moulds (from 18), 8.5 s`, and that build succeeded (129 panels, 11.2 s at load about 10). **Not fixed for panels_set without a frame** (finding 3). |
| 4 | Knot lines missing from the lattice | **Fixed in the judge** (`ridge-judge.mjs`: under-read 0.35 to 0.42 %, from fd step 1e-3, where s12 found 3.6 to 13.2 %). **Not fixed in the product's bending figure** (finding 1). |
| 5 | Greedy adversary | Not re-timed. The hand-off's proof (each candidate's neighbours fitted at most once, so at most N(N-1) fits) reads correctly against `greedyMoulds`; under the 360 cap that is at most 129,240 fits. |

## Findings, most serious first

### 1. Medium-low (product; the judge catches it). The product's bending strain ignores knot lines, so it can call a panel cold-bent that the judge rejects

fs-fix14 passes the surface's interior knots to `surfaceCurvature` (`rationalise/measure.ts`), but the function only adds them to the Gaussian reading:

```ts
any = true; gauss = Math.max(gauss, Math.abs(c.gauss_per_m2));
if (i <= steps && j <= steps) kappa = Math.max(kappa, c.k_max_per_m);
```

Points with `i > steps` or `j > steps` are the knot crossings, so kappa_max, and with it the bending term s kappa / 2, is still read on the uniform lattice alone. The judge (`panelCurvature`) reads both on the knots, as the fs-judge16 contract states ("K and kappa_max also read on the shape's interior knot lines").

Reproduction (`ridge-judge.mjs`, review s12's ridge, a 13 x 5 net with one raised row, the knot midway between two lattice lines, panels of 1, 2 and 3 spans; my dense read is 801 lines):

| Raised row D, panel length | Dense kappa_max | Judge | Product | Product bending (3 mm) | Judge bending |
|---|---:|---:|---:|---:|---:|
| 0.05 m, 0.3 | 0.5198 | -0.35 % | -10.85 % | | |
| 0.15 m, 0.3 | 1.3194 | -0.41 % | -13.18 % | 0.00172 | 0.00197 |
| 0.17 m, 0.3 | 1.4793 | -0.41 % | -13.43 % | **0.00192, under the 0.002 limit** | **0.00221, over it** |

At D 0.17 the ridge is nearly cylindrical (the membrane term is small), so the product records a cold-bent panel that the judge's `panel-formable` row fails. That direction is safe for fabrication, since the judge rejects the design, but the agent receives a refusal that the product's classifier said would not happen. On the product's own designs s12 found the gap at 0.04 % (`lattice-gap.mjs`), so it needs a ridge on a knot to bite.

**Fix.** Drop the `i <= steps && j <= steps` condition (read kappa at every point, as the judge does), and add the ridge at D 0.17 as a product test that the product's class equals the judge's.

### 2. Medium (product). Form-found calls run 1.3 to 2.3 times their estimate while the calibrated rational class runs 1.1 to 1.3 times, so calls estimated at 14 to 16 s take 22 to 29 s

All rows below ran in one session on the loaded machine; `-nb` rows ran with the budget check off.

| Call | Panels, moulds, net | Estimate | Measured | Measured / estimate |
|---|---|---:|---:|---:|
| Rational weights 12, 0.75 m bays, conventional (`ratrem-nb`) | 129, 18, 4 x 4 | 31.7 s | 34.7 s | 1.09 |
| Same patch, robotic-forming, 0.75 m bays (`ratB-rob-frame`) | 129, 0 | 8.5 s | 11.2 s | 1.32 |
| Pavilion 0.5 m conventional (`pc-0.5`, `pcconv-0.5-again`) | 176, 14, 10 x 10 | 14.3 s | 24.2, 29.8 s | 1.69, 2.08 |
| Pavilion 0.5 m robotic (`pcrob-0.5`) | 176, 0 | 10.8 s | 24.1 s | 2.23 |
| Pavilion 0.45 m (`pc-0.45`, `pc-0.45-nb`) | 192, 13 | 14.9 s | 26.8, 24.0 s | 1.80, 1.62 |
| Pavilion 0.4 m (`pc-0.4`, `pc-0.4-nb`) | 216, 14 | 16.3 s | 24.5, 22.1 s | 1.50, 1.36 |
| Pavilion 0.35 m (`pc-0.35`) | 234, 13 | 17.0 s | 36.8 s | 2.17 |
| Pavilion 0.3 m (`pc-0.3`, `pc-0.3-nb`, again) | 276, 14 | 19.3 s | 38.6, 29.0, 43.5 s | 2.00, 1.50, 2.26 |
| Pavilion 0.3 m robotic (`pcrob-0.3`) | 276, 0 | 15.8 s | 27.7 s | 1.75 |
| Net 32 x 32, all edges supported, 0.5 m, budget on (`ff32all-0.5`) | 196, 14, 8 x 8 | 14.3 s | 28.8 s | 2.0 |

Load alone does not explain the split: the rational patch, the class the fit was calibrated on, ran at 1.09 and 1.32 in the same session, and the form-found calls at 1.36 to 2.26, with or without moulds and at both the 8 x 8 and 10 x 10 nets. fs-fix14 measured the form-found pavilion at 0.92 to 0.97 of its estimate, but against fs-judge15. A probable cause, which I did not isolate: fs-judge16 merged afterwards and reads every panel's curvature on the surface's interior knot lines and its membrane lengths on the lattice. A 4 x 4 rational patch has no interior knots; a form-found net fitted at 8 x 8 or 10 x 10 has 4 or 6 a side. The per-panel term (0.05 s) does not depend on the net. The fs-fix15 refit to 10 x 10, which fs-fix15 says was not re-measured, adds to the mould term only (0.25 s a mould against 0.18 s at 8 x 8).

The consequence is that the budget admits form-found calls that run past 20 s. At this load, robotic pavilions estimated at 10.8 and 15.8 s took 24.1 and 27.7 s. The 20 % margin the refusal states does not hold for this class, and refusals now cost time too: the 0.25 m refusal took 12.9 s before it answered, because `remedy.ts` runs panelise and rationalise on each candidate width, bay, profile and weight, a cost the estimate does not count.

**Fix.** Re-measure the per-panel term against the merged judge on an idle machine, for a form-found net at 8 x 8, 10 x 10 and 12 x 12 and for patches with and without interior knots. Make it depend on the knot count, or on the controls as the mould term does. Bound the remedy search (stop at the first candidate that builds, cap the trials), and include its time in what a refused call may spend.

### 3. Low (product). The conventional rational patch refused without a frame names no remedy, while robotic-forming at 0.75 m panel bounds builds it

Conventional-2026, weights 12, `panels_set` with sheet AL5005-3.0-1500x3000 and no frame (`ratB-conv-noframe`; the frame_set at 0.75 m bays had been refused first in `ratrem`) is refused in 8.0 s with:

`cell u 1 of 6, v 2 of 3 (0.87 x 4.59 m): halved 7 times along u, never along v, it leaves 18.7595 mm off the surface against 5 mm; panel bounds of 0.75 m take 43.9 s on 21 moulds (weights 12:1: 1.2 s of each): no change tried builds it inside the 20 s budget`

Under robotic-forming the same call names `set max_width_m and max_length_m to 0.75 (re-run: 296 panels)` (`ratB-rob-noframe`), and that call builds: 296 panels, 0 moulds, panel-formable, kink, divergence and surface-deviation all 1 (`ratD-rob-noframe-075`, 21.7 s at this load against an estimate of 16.8 s). On the blocked path `remedyText` tries the other profile by `levers.run({ profile })` alone, which still asks for the unbounded panels that fail the tolerance, so the profile lever never meets the bounds that make it work. **Fix.** On a `BudgetBlocked` build, run the other profile at the blocked bounds (`at`), and name both changes together.

### 4. Low (product). The panel-count refusal still names an area ratio that was not re-run

At `max_width_m 0.22` (378 panels) the reply is `raise max_width_m or max_length_m for at most 360 panels (about 1.1x the panel area)`. This is the one refusal left that names a lever without re-running it, against fs-fix14's rule. Following it lands in the mould refusal, which then names 0.3 m correctly. **Fix.** Run the same width search as `remedy.ts` from the cap refusal.

### 5. Information (judge). The rule's explicit polar map slightly exceeds the rule on a large square at R 1 m; the flat blank does not

On a 1.2 m square on a sphere of R 1 m (|K| y^2 = 0.36), the geodesic polar map about the centre needs 0.1070 against the rule's 0.1063, 0.7 % over; the chord stands in for the geodesic radius, and the sin term is cut at leading order. A relaxed least-squares blank of the same panel needs 0.0845 (ratio 1.26), so no panel is admitted that a sheet cannot take. The neglected terms are as the contract lists them, and they matter only beyond |K| r^2 of about 0.3, which is outside the moulded limit of 0.05.

## The membrane rule, attacked

`membrane-attack.mjs` evaluates the rule with the judge's `membraneLengths` and `stripArea` on the 17 x 17 lattice of a 5 x 5 panel, with |K|max read by my own finite differences on a 65 x 65 lattice. It compares the rule with the least strain of several flat-to-shape maps computed independently on a fine lattice (about 12 cells across the short side): an explicit discrete Fermi development about the middle line, an explicit geodesic polar map about the centre (spheres), and position-based least-squares relaxations started from the plane projection, the Fermi development and the polar map, reading the largest principal strain per triangle. The smallest of these is an upper bound on what the sheet needs, so the rule is unsafe only if it reads below that smallest figure.

| Family (cases) | |K| y^2 up to | Rule / least map, least (median) |
|---|---:|---|
| Squares 0.6 to 1.2 m on spheres R 1 to 3 m (9) | 0.36 | 1.26 (1.48) |
| Straight strips 0.25 to 0.5 m wide, 1.5 to 2.4 m long (6) | 0.64 | 1.48 (1.50) |
| Rings round the crown, rho0 0.4 to 1.0 m, width 0.3 to 0.8 m, spans 90, 180, 270 degrees, g y up to 0.49 (45) | 4.7 | **1.18** (1.66), at R 1.2 m, rho0 0.8 m, 270 degrees |
| Pole wedges, 30 to 90 degrees, the collapsed edge at 4 % (9) | 0.24 | **1.05** at 90 degrees, R 1.2 m (the polar map, 0.0358 against 0.0374) |
| Triangle-like cells, short edge 5 % (6) | 0.24 | 1.13 (polar map) |
| Saddles and hypars, squares and strips, including one off-centre with varying K (18) | 2.1 | 1.51 |

Nothing read below 1. The leading-order error never put the rule on the unsafe side at realistic sizes: the closest case, 1.05, is a 90 degree wedge whose far corners stand 0.59 m from its centre lattice point, and its margin does not shrink with curvature (1.05, 1.07, 1.08 at R 1.2, 2, 3 m), so it is geometric, not a higher-order term. A ring of 270 degrees at |K| y^2 of 3.2 still held at 1.18, because of the g y factor. Panels on knot lines are covered by the knot reading of |K| (finding 1 concerns kappa only).

Two limits of the method: my relaxation converges poorly on triangle-like cells and wedges (the relaxed blanks stayed above the explicit polar map there), so for those shapes the margin is against the explicit map only; and `logM-battery-pbd-unconverged.txt` shows what an unconverged blank does to the ratio (0.02 on a straight strip). The judge's own Gauss-Newton blank (`fixtures/flat-blank.mjs`) reported 1.02 on a half-ring; I found no case below it.

## Form-found fit across grids and supports

24 nets on a 12 x 8 m plan (`probe-ff.mjs`: grids 16 x 12 to 32 x 32, supports v0v1, all four edges, u0v0; q_ratio and edge_q_ratio varied) all built, with a fit deviation between 0.22 and 4.53 mm (the 32 x 32 nets with all edges or u0v0 supported came closest to the 5 mm tolerance). Built and scored: the 32 x 32 all-edges net at 0.5 m reads `formfind-honest`, `formfind-net`, `formfind-rise`, `formfind-inputs`, `panel-formable`, `surface-deviation`, `kink-angle` and `divergence` all 1 (total 0.5637, limited by `member-shape-allowed`, a frame matter); the 24 x 16 u0v0 net reads the four formfind rows 1 and its panels_set is refused with a tolerance remedy naming 0.75 m bays. I did not see a dishonest fit record.

## Judge gaps

- Neglected higher-order terms of the membrane rule (finding 5), and its assumptions that a panel is star-shaped about its centre and a ribbon about its middle line, which the contract lists.
- The geodesic curvature g is read over one grid spacing (four lattice steps); a middle line whose geodesic curvature peaks between stencils is smoothed, and A(y, g) is steep as g y nears 1. I did not build a case for this.
- The pointwise |K|max still spreads a free-edge band over the whole panel (fs-judge16 says so itself).
- Seam and kink rows are not critical, steep cells split along u only, and the preview check is static (owner decisions).

## What I could not verify

- Any timing on an idle machine. Load was 9.6 to 16 throughout; the absolute times are inflated, and finding 2 rests on the same-session split between the rational and form-found classes. The cause I propose (fs-judge16's knot reading against a fit made before it) is not isolated.
- `node judge/check-run.mjs --suite design --profile conventional-2026` was run on one export only, the 32 x 32 all-edges net (`.agent-work/review-s13/v/checkrun-ff32all.txt`): 0.564 BELOW, limited by member-shape-allowed, equal to the product's `design_score` (0.5637). The other design scores above are the product's `design_score`, which calls the judge.
- ff2-conv and ff4-conv were not rebuilt over stdio (the run was cut to keep within time); the greedy adversary was not re-timed.
- The full selftest, lint, product tests and stage suites, which write outside my permitted folders.
- Whether 0.002 and 0.05 match a fabricator's figures; every limit is `verified: false`.

## Side effects of this review

I wrote only `review/s13-validator.md` and files under `.agent-work/review-s13/` (`v/` and `trash/`). check-run wrote `judge/.scratch/selftest-fast.json` and `.agent-work/judge-preview-fixture/`, neither present before; both were moved to `.agent-work/review-s13/trash/side-effects/`. The budget bypass ran through a Node module hook in my scratch folder; no repository file was edited, and `git status` shows only this report. Every stdio server I started was stopped after its case (one sequential run was stopped early by killing its driver and shell, and I checked that no server outlived it). I waited on processes with `kill -0` or for an output file, never with `pgrep`.
