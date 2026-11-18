# Stage 21 validator report: Framespec at 3c2e6c1 (fs-judge33, fs-judge34, fs-fix28)

**Score: 5.5 / 10.** The three s20 findings are fixed by my own measurement, and fs-judge33's in-plane reading is right where it says an arch stands on footings: the pilot garden shells are now accepted at 0.90 with purlins at 0.05 to 0.08, the figure my s20 analysis gave. The score falls from s20's 7 because two families of wrong designs are accepted by check-run from plain MCP calls with default settings, and the goal's "no high or medium finding open" is not met:

- vault ribs over their deflection limit by the judge's own row and by fe3d under both joint models (finding 1);
- a corner-supported free patch at 8 to 10 m, 2.5 to 5.1 times over its limit by fe3d with bolted crossings. fs-judge33's assumption that a line of a lower level takes an arch's thrust newly accepts two of these (finding 2).

All figures were taken in the pinned worktree with Node 25.9. `v/` means `.agent-work/review-s21/v/`.

- **Tools.** The s20 tools were copied into `v/` and repointed. `fe3d.mjs` no longer calls the removed `archParts`. `p1.mjs` now prints the judge's arch rows with their assumed ends (pin or roller) and what holds them.
- **Product calls** go through `v/drive.mjs` over stdio, one server per call list (`v/calls/`, replies in `v/out/`). `v/runset.mjs` then reads each export with the judge (`p1.mjs`) and with fe3d, bolted and rigid; its logs are `v/runset1.log` and `v/runset2.log`.
- **fe3d** is s20's independent whole-frame linear analysis, used as the brief's reference with bolted crossings. Each line is continuous, crossings are tied in translation only, and supports are pinned. Where bolted mode reports a mechanism (barn, half-revolve: about 11 m), only the rigid figure is used.
- **Fix prototypes** are copies of `judge/` and `data/` in `.agent-work/review-s21/jfix*/`, compared over the documents by `v/cmpfix.mjs`. The judge at 435a44a, before fs-judge33, was extracted read-only by `git archive` into `.agent-work/review-s21/j435/`.

## Findings, most serious first

### 1. High (judge; reachable over MCP with defaults). Vault ribs over their deflection limit are accepted, by the judge's own figure and by fe3d under both joint models

**Reproduction.** `v/calls/va2.json` to `va5.json` are the plainest form in the guide: `design_new` with `surface: {kind: extrude, arch: {span_m, rise_m}, length_m: 9}` under the default conventional-2026 profile, `frame_set` with catalogue sections, `panels_set`, `design_score` and `design_export`.

| Design | Product reply and check-run | Judge rib row (in-plane, pinned feet) | fe3d bolted / rigid |
|---|---|---|---|
| va4: span 10, rise 5, SHS75x75x4.0 ribs at 3 m | 0.8509 yes; check-run 0.851 ACCEPT | rib-2-1 52.3 / 40.0 mm (1.31) | 1.43 / 1.23 |
| va2: span 14, rise 7, SHS100x100x5.0 at 3 m | 0.8234 yes; 0.823 ACCEPT | 70.2 / 56.0 mm (1.25) | 1.22 / 1.11 |
| va3: span 12, rise 6, SHS100x100x5.0 at 4.5 m | 0.9105 yes; 0.910 ACCEPT | 54.6 / 48.0 mm (1.14) | 1.24 / 1.10 |
| va5: span 13, rise 6.5, SHS100x100x5.0 at 3 m | 0.8695 yes | 52.2 / 52.0 mm (1.004) | 1.06 / 0.95 |
| va1: span 12, SHS75x75x4.0 at 3 m (control) | 0.722 refused | 2.26 | 2.31 / 2.12 |

The reply for va4 itself says "rib-2-1 deflects 52 mm against 40 mm (preliminary) as an arch of 10.00 m on pinned feet" and reports `accepted: yes`.

**Why it passes.** The deflection row is graded: `ramp(ratio, bad_ratio 2, 1)` over the members, blended as 0.4 mean plus 0.6 minimum. The row is critical, so it scales the total by 0.6 + 0.4 x its score. With every other member at 1, one member at ratio r leaves the row at 0.4 + 0.6 (2 - r), so a design with a mean of about 0.98 is accepted up to r of about 1.7. The rule predates fs-judge33; at 435a44a va2 to va4 were accepted too, at 0.8267, 0.9125 and 0.8552. This answers fs-judge33's blocked item 3: the blending does accept wrong designs, and here the judge's in-plane figure tracks fe3d within 10 %.

**Narrowest fix, measured (`jfix3`).** An arch row whose two ends both stand on supports, with no lines landing on it, scores 0 for that member once its ratio passes 1. The reading there is the stated footing condition, and it tracks fe3d. Measured over the 42 cage, pavilion, vault and free documents (`.agent-work/review-s21/cmp-jfix3.txt`):

- It refuses va2 to va5 (0.73 to 0.74).
- It changes no other verdict, and pilot cage-pavilion-B-001426 stays accepted.
- A blunter version, without the both-ends-on-supports condition (`jfix2`), falsely refuses 001426: its roller-read roof line reads 1.25 against fe3d 0.27.
- The threshold falls between va5 (1.004 by the judge, 1.06 bolted and 0.95 rigid by fe3d) and the accepted v12100 (0.79 by the judge, 0.88 by fe3d).

I did not run it on the fixtures, the sweep or the selftest, and its first job would be a seeded case (va4) and a known-good one (v12100). Beam rows and landed arch rows over-read the frame (crease 1.49 against fe3d 0.81, the pavlow-191734 head 1.25 against 0.46), so a hard limit there would cost false refusals and is not proposed.

### 2. High (judge; reachable over MCP with defaults; newly opened in part by fs-judge33). A corner-supported free patch is accepted while its frame, with bolted crossings, deflects 2.5 to 5.1 times its limit

**Reproduction.** `v/calls/fr10.json` is the RECIPES.md Free patch with `size_m [10,10]` in place of `[6,6]`, with everything else as the recipe (CHS88.9x4.0 at 1.2 m, default `supports: low`, which holds the four corners). `fr8`, `fr8flat` (8 m, crown 1.6 m) and `fr6s50` (6 m on SHS50x50x3.0) are its siblings; `v/sweepfree.mjs` builds them.

| Design | Product reply and check-run | Judge's worst arch row | fe3d bolted (rigid) | At 435a44a |
|---|---|---|---|---|
| fr10 | 0.9257 yes; check-run 0.926 ACCEPT | edge purlin 0.12; interior lines 0.00 | 205.6 / 40 mm, **5.14** (0.47) | 0.6987 refused |
| fr8flat | 0.9796 yes; 0.980 ACCEPT | 0.14 | 87.6 / 32 mm, **2.74** (0.58) | 0.6772 refused |
| fr8 | 0.9778 yes | 0.05 | **2.49** (0.20) | accepted |
| fr6s50 | 0.8924 yes | 0.03 | **4.32** (0.36) | accepted |
| Free recipe (6 m) | 0.9776 yes | 0.02 | 1.05 (0.09) | accepted |
| Controls: fr10 with `supports: perimeter`; fr10 on CHS168.3x6.4 | 0.9269 and 0.9665 yes | 0.01, 0.06 | 0.01, 0.76 | |

**What the judge reads.** fs-judge33 pins an arch end that stands on "a line of a lower level". On a four-corner patch, each interior rib and purlin ends on an edge line, which is itself an arch held only at the two corners. The edge line therefore holds the interior arch's thrust only by bending sideways, out of its own plane. The judge reads the interior lines at 0.00, and the edge lines carry their landing reactions in their own plane at 0.02 to 0.14. With bolted crossings the grid has no in-plane shear stiffness, and fe3d reads the crown 2.5 to 5.1 times over. With moment-rigid crossings the same frames read 0.20 to 0.58. The export lists every connection as `type: unresolved`, and nothing in the document or the guide says the crossings must be moment-rigid. This is s20 finding 4 (then low, at 1.05 to 1.14), now at five times the limit. fs-judge33 newly accepts fr10 and fr8flat: before it the beam rows refused them, and the in-plane reading now pins their interior lines on the flexible edges.

**Who reaches it.** An agent following the Free recipe that asks for a larger canopy. It needs one changed number and the defaults.

**Fixes, measured.**
- **(a) A lower line takes the thrust only where it has a support at the contact (`jfix`, measured).** This refuses the whole Free family, at 0.60 to 0.71, but it also refuses the Free recipe (read 1.73 against fe3d 1.05 bolted and 0.09 rigid). It falsely refuses `cg2`, a cage open on two opposite sides and accepted today: its roof lines read 3.87 against fe3d 0.78. Across the 129 documents (`cmp-jfix.txt`) it changes no other verdict. It is too blunt to ship as it stands.
- **(b) Proposed, not built: give the end a spring.** Load the lower line's stretch with the arch's horizontal reaction, square to that stretch and in plan, using `lib/inplane.mjs` on the lower line laid flat. Read the end as a roller when that stretch deflects more than a small share of the arch's chord. This keeps the cage edges that fe3d shows to be stiff, and lets go of the edge arches held only at their corners.
- **(c) Whichever of these is chosen,** add a sentence to the fabrication outputs whenever an accepted design's arch ends rest on lower lines: the crossings must be moment-rigid. Joint fixity is otherwise unstated, and it is the whole difference here.

### 3. Low (judge). Further spellings of a second cage copy pass, and a long string crashes the page check

`v/pv4.mjs` splices the 24 vertices into the guide box page (`previewCage`).

- **New spellings that pass with `failed: []`.** The float32 or float64 bytes written as a JSON array of numbers 0 to 255, base32, and brotli-base64 JSON.
- **Spellings fs-judge34 already lists as open,** which also pass: int32 in mm as base64, int16 in cm, float16 and ascii85.
- **Caught:** a data URI, deflate-hex, percent-encoding, numbers as strings, CSV, decimal commas, a reversed string, double base64, hex in a key, a base64 string split in two, a translated-then-packed copy and split x, y, z columns.

**Run time and size (`v/pvt.mjs`, `pvt2.mjs`).**
- A page carrying 100 kB of random valid base64 takes 10.5 s and fails `copies`, a chance match of decoded floats.
- Twenty 50 kB strings take 53.6 s.
- A single 1 MB base64 or hex string throws "Maximum call stack size exceeded" at `own.push(...numbersOf(x))` in `cageValueCopies` (`judge/lib/preview.mjs` line 558). `runCheck` turns the throw into an error row scoring 0, so the result is a refusal, not an acceptance.

Every honest cage page I made (20 pages: box, entrance, ent324, roof, trunk, crease, torus, the pavilions, tr1 to tr3, cg2, cgx, long and their perimeter twins) reads `failed: []` in 75 to 90 ms.

**Fix.** Decode byte arrays of 0 to 255, base32 and brotli, or fail any string or byte array over a few kilobytes outside the sanctioned fields. Replace the spread push with a loop.

### 4. Low (judge, unverified cause). The judge reads vault ribs 7 to 10 % under fe3d

The judge reads v12100 at 37.9 mm and fe3d at 42.2 bolted and 37.0 rigid. On va4 the figures are 52.3, 57.4 and 49.4. The judge's figure sits between the two joint models, so this is a bound and not an error, but it is on the unsafe side of the bolted reference. A likely cause, which I have not measured, is purlin self-weight not reaching the rib's load. Finding 1's threshold would absorb it.

## Brief item 1: other attacks on fs-judge33's reading (fe3d bolted as reference)

No other accepted design I built reads over 1 by fe3d bolted:

| Design | Verdict | Judge's worst row | fe3d bolted (rigid) |
|---|---|---|---|
| torus | 0.9764 | ring beam 0.88 | 0.1 mm |
| drum, cone | 0.9991, 0.9994 | 0.05, 0.06 | 0.01 |
| drum25 | 0.9991 | 0.08 | 0.00 |
| half-revolve | 0.9979 | 0.05 | mechanism (0.01) |
| barn (extruded profile) | 0.9992 | 0.28 | mechanism (0.17) |
| vault | 0.9996 | 0.24 | 0.11 |
| v12100 | 0.9126 | 0.79 | 0.88 |
| box | 0.979 | arch 0.36 | 0.07 |
| entrance, ent324 | 0.9747, 0.971 | 0.46, 0.51 (a roller end on ent324) | 0.11, 0.10 |
| trunk | 0.9639 | 0.42 | 0.25 |
| roof | 0.9742 | 0.19 | 0.06 |
| crease-topped box | 0.8561 | beam 1.49 | 0.81 |
| form-found four edges | 0.9785 | 0.02 | 0.00 |
| pavlow-191734 | 0.9119 | head 1.25, 22 lines landing | 0.46 |
| pavlow-193103 | 0.9732 | head 1.01, 25 lines landing | 0.38 |
| cg2: cage [8,5,3] open on both long sides, `supports: low` | 0.9816 | 0.86 | 0.78 |
| cg2p: the same, `supports: perimeter` | 0.9816 | 0.86 | 0.64 |

Refusals, for the record:
- **True:** cgx (open on two adjacent sides), judge 14.8 against fe3d 12.9.
- **False, under the kept grillage reading:** tr1 to tr3 and pavw-8 at 0.58 to 0.97, and `long` (a 14 m box) at 3.64 against 0.11. pavilion-v1 inside pavlow-191734 reads a 12.9 m wall girt under roof load at 12, against fe3d 0.12.

A heavier `long` that the judge accepts was not tried. `longo`, a 14 m cage open on one side with perimeter supports, hung in the server for over eight minutes before I stopped it, and the stalling call is not named (see "could not verify").

## Brief item 3: s20 findings re-measured

| s20 # | At 3c2e6c1 |
|---|---|
| 1 Medium: smooth arch crown read as a beam | **Fixed.** Pilot garden shells 033052, 151222 and 195804 read 0.9026, 0.9018 and 0.8988, accepted, with crown purlins pinned on supports at 2.0 / 24, 1.3 / 24 and 1.5 / 24 mm (s20's fe2d: 2.0, 1.3 and 0.9). |
| 2 Low: fold under 30 degrees | **Fixed.** `v/fold25b.mjs`: drum25 with `ring-2` deleted and the records rewritten reads 0.5831 (panel-support 0, 16 fold sides); drum25 honest reads 0.9991. |
| 3 Low: binary or nested preview copies | **Fixed for the three named** (hex float64, base64 big-endian float32, nested gzip-base64 all fail `copies`); further spellings in finding 3. |

## Brief item 5: product total against check-run

| Export | Profile | Product reply | check-run |
|---|---|---|---|
| fr10 | robotic-forming | 0.9257 yes | 0.926 ACCEPT |
| fr8flat | robotic-forming | 0.9796 yes | 0.980 ACCEPT |
| cg2 | robotic-forming | 0.9816 yes | 0.982 ACCEPT |
| tr3 | robotic-forming | 0.7246 no | 0.725 BELOW |
| va2 | conventional-2026 | 0.8234 yes | 0.823 ACCEPT |
| va3 | conventional-2026 | 0.9105 yes | 0.910 ACCEPT |
| va4 | conventional-2026 | 0.8509 yes | 0.851 ACCEPT |
| vault | conventional-2026 | 0.9996 yes | 1.000 ACCEPT |

All eight agree to check-run's three decimals. Each check-run took one to three minutes.

## Judge gaps

- **Graded deflection rows** accept a member up to about 1.7 times its limit when the rest of the frame is sound (finding 1).
- **Thrust at a lower line** is assumed, not read; the lower line's own lateral stiffness is never checked (finding 2).
- **Joint fixity** is not stated in the document or read by any row; grid shells depend on it (finding 2).
- **The grillage reading** (decided) over-reads cage roofs 2 to 30 times against fe3d bolted, and wall girts are loaded as roof purlins (pavilion-v1).
- **The preview value decoder** misses byte arrays, base32, brotli and the binary integer and half-float spellings already listed, and crashes on strings of about 1 MB (finding 3).

## What I could not verify

- **fe3d's limits.** It is linear, with no buckling and no roof diaphragm; bolted panels fixed to the grid would add shear stiffness that it omits, and that the judge also does not read. Its two joint models bracket the joint, not the footing.
- **The fixes.** jfix and jfix3 were measured on 129 and 42 documents; none was run on the fixtures, the sweep or the selftest (the brief excludes the selftest). Fix 2(b) was not built.
- **`longo`'s stall:** which call ran past eight minutes, and whether it would finish.
- **The cause of finding 4.**
- **fe3d on the cage-ring-B pilot exports,** and a revolve with a flat crown.

## Side effects of this review

- **Files written:** this report, `.agent-work/review-s21/progress.md`, `.agent-work/review-s21/v/` (scripts, call lists, replies, workspaces, mutants), and the read-only judge copies `jfix`, `jfix2`, `jfix3` and `j435`, with comparison files, all under `.agent-work/review-s21/` (37 MB).
- **Files read outside the worktree:** the pilot exports and my s20 tools under the framespec scratch folder, read only.
- **check-run's side effects:** check-run created `judge/.scratch/` and `.agent-work/judge-preview-fixture/` (gitignored); I moved them to `.agent-work/review-s21/trash/side-effects/`.
- **Processes and git:** I stopped the `longo` driver and its server by pid. Every process I started has exited. No git command that changes anything was run, and nothing was deleted.
