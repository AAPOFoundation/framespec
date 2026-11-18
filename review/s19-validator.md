# Stage 19 validator report: Framespec at 8b5540e (fs-fix26, fs-fix27, fs-guide4, fs-judge30)

**Score: 6.5 / 10.** Review s18's four findings are fixed by my own measurement:

- the rib deleted from the Free recipe is refused;
- the full-height entrance at [3,2,4] is accepted at 0.971 by check-run;
- stubs no longer carry a side;
- the two object copies of the cage that s18 named are counted.

The product's total equals check-run on all ten documents I scored, and the three pilot refusals are true refusals. The score falls half a point below s18's 7 because of one high finding, reachable through the MCP tools with default settings:

- **The opening's head is never read in bending, and a pavilion whose head certainly fails is accepted (finding 1).** The pavilion has the whole long wall removed. On a cage with an opening that reaches the ground, the judge reads jamb, head and jamb as one "arch", held to span over depth only.
  - At box_m [12,4,3], under the default `supports: low`, the design is accepted at 0.873 by check-run.
  - Its 10.71 m CHS88.9 head deflects at least 73 mm against 43 mm even if both ends were fully fixed, which is the most any knee could give. As a simple span it deflects 366 to 659 mm.
  - At 6 m, the size of fs-fix27's lever (0.9743), the same reading is bounded: the fixed-end figure is 8 to 9 mm against 22 mm.

There is also one medium finding, an author-written drum that loses its joint ring and is accepted with a 63-degree skin fold that no member backs (finding 2).

All figures were taken in the pinned worktree with Node 25.9. `v/` means `.agent-work/review-s19/v/`.

- **Product calls.** I drove the product over stdio with `v/drive.mjs`, one server per call list, each closing at the end of its list. The call lists are in `v/calls/` and the full replies in `v/out/`.
- **Mutants.** I scored mutants in process through the judge's own `loadContext` and `scoreDesign` (`v/lib.mjs`).
- **check-run.** I ran check-run one document at a time. Its first run built the cached fast selftest (254 s, 3.1 GB peak), and every verdict is ACCEPT or BELOW, with no instrument line.

## 1. Review s18 findings rechecked

| s18 # | At 8b5540e (my measurement) |
|---|---|
| 1 Rib deleted end to end | **Fixed while the records stand.** Free recipe minus `rib-4` with records as exported: connections-listed reads 0 (fs-judge30's seeded case). The residuals are in section 3. |
| 2 Cage cell test (P130) | **Fixed.** `v/calls/ent324.json` (full-height entrance at [3,2,4]): the product reads 0.971 accepted, and check-run gives 0.971 ACCEPT. |
| 3 Second cage copy as objects | **Fixed for the forms named.** In `v/pv.mjs`, `{x,y,z}` objects and `{n, p:[x,y,z]}` objects both read `copies`. Other forms still pass (finding 4). |
| 4 Stubs carry a side | **Fixed.** On the guide box, `top-1-0:s1` replaced by straight stubs of 0.12 m or 0.03 m on its path points (`v/s18f34.mjs`) reads panel-support 0.383 with 6 uncarried sides, and the design is rejected at 0.531. |

## 2. Findings, most serious first

### 1. High (judge; reachable over MCP with default supports). A head over a ground-reaching opening is read as part of an arch, so a pavilion whose head fails is accepted

**Reproduction.** `v/calls/pavw-12.json` contains five calls: `design_new` with the cage `box_m [12,4,3]`, `divisions [3,2,2]`, `remove ["bottom-*","y0-*"]`, robotic-forming; then `frame_set` with CHS88.9x4.0 ribs at 2.5 m and purlins at 2 m and `supports: low` (the default); then `panels_set`, `design_score` and export.

- The product reads **0.8731 accepted**.
- `node judge/check-run.mjs --suite design --input .agent-work/review-s19/v/ws/pavw-12/designs/pav12/exports/pav12/design.json --profile robotic-forming` gives **0.873 ACCEPT**, limited by prelim-span-depth (an arch rib, span over depth 135).
- Every other structural row reads 1.

**What the judge reads** (`v/frameprobe.mjs`):

- **The opening loop is one arch.** The base loop (`E0-4..E0-12`, closed, 27 supports at z ≤ 0.01) ends in one stretch of 14.8 m (6 m wall: 12.89 m) that runs up one jamb, round the knee, across the head and down the other jamb. Its rise over its chord is about 0.5, so it is an arch, held to span over depth only and to no beam row.
- **The roof is held at the head.** The roof lines that run from the back wall to the head (`top-*:t*`, ribs `E9-19`, `E10-20`) are each one arch stretch from foot to head. They count as held at the head because their ends meet that level-0 loop.

**The head as a beam** (`v/head.mjs`, the judge's own figures):

| Item | Figure |
|---|---|
| Straight part between the knees | `E22-23`, `E23-24`, `E24-25` |
| Load (`roofLoad`) | 0.329 kPa |
| Deflection limit | L/250 (`prelim.deflection_span_ratio`) |
| E | 200 GPa |
| Ix (CHS88.9x4.0) | 0.963e6 mm4 |

Tributary width is taken at 1, 1.76 or 2 m. 1.76 m is half the distance to the nearest parallel roof line, as `frame.mjs tributary` takes it.

| box_m x | Head | Accepted | Simple-span deflection | Fully fixed ends (one fifth) | Allowed |
|---|---|---|---|---|---|
| 6 (fs-fix27's lever, 191734) | 5.42 m | 0.9743, check-run 0.974 | 24 / 39 / 43 mm | 5 / 8 / 9 mm | 22 mm |
| 8 | 7.18 m | 0.9722 | 74 / 119 / 133 mm | 15 / 24 / 27 mm | 29 mm |
| 10 | 8.94 m | 0.9361 | 178 / 286 / 320 mm | **36 / 57 / 64 mm** | 36 mm |
| 12 | 10.71 m | **0.8731, check-run 0.873** | 366 / 589 / 659 mm | **73 / 118 / 132 mm** | 43 mm |

**Why the 12 m case is a false acceptance, not a reading question.** No knee can do better than fixed ends. At box x 12 m, even the least tributary gives 1.7 times the allowed deflection. At 1.76 m the simple-span bending stress is 438 MPa against fy 350, and the end moment of a fixed-ended beam is two thirds of that.

**Who can reach it.** An agent using the MCP tools alone, with default supports, building "a pavilion open along one side". The pilot task `cage-pavilion` asks for this form.

The three pilot levers stand at 6 m and are within the bound:

| Run | Reply names | Following the reply | Head |
|---|---|---|---|
| 191734 | `supports low (judged 0.9743, accepted)` | 0.9743 | — |
| 193103 | `supports low (judged 0.9764, accepted)` | 0.9764 | 5.61 m; fixed-end 6 to 10 mm against 22 mm |
| 195306 | `supports low (judged 0.8884, accepted)` | 0.8884 | Lintel under a wall face; not measured |

**Fix (judge).** In `lib/prelim.mjs arches` (or `frame.mjs stretches`), also read as a beam, held at its ends, the longest part of an arch stretch whose own rise over chord is under `arch_min_rise_ratio`.

- **What it catches.** On these portals that part is the head, and it fails the deflection row at 10 and 12 m.
- **What it does not move.** On a circular arc that part is at most about 0.4 R long (1.2 m on the vault's 3.075 m ribs), well inside every beam row.

I did not run this on the sweep or the fixtures.

### 2. Medium (judge; reachable by an author). A drum without its joint ring is accepted at 0.9989, with a 63-degree skin fold that no member backs

**Reproduction.** `v/item1.mjs` and the mutants in `v/mut/`. The drum is the revolve `{start:[3,0], segments:[{to:[3,1.5]},{to:[1,2.5]}]}` with the Cone recipe's frame and panels. It exports at 0.9991 (conventional-2026), with rings `ring-1` (base), `ring-2` (wall-to-roof joint, z = 1.5) and `ring-3` (crown). I deleted the 16 pieces of `ring-2` together with their connection entries:

| Mutant | Total | Notes |
|---|---|---|
| `frame.counts` removed | **0.9989, accepted** | Every row reads as before; panel-support 1 with 0 uncarried sides. |
| counts rewritten to `purlin_lines: 2` | **0.9989, accepted** | — |
| counts left as exported | refused (fs-judge30) | Connections-listed reads 0. |

**What is accepted.** `v/sides.mjs` reads every panel side:

- **The fold.** The 16 seams between the wall cylinders (P1 to P16) and the roof cones (P17 to P32) meet at 63 degrees, and with the ring deleted no member lies along any of them.
- **The frame.** The sloping rafters stand on the wall posts with no ring tie at the knee. The 16 posts are "gravity not assessed", and the comment in lib/prelim.mjs excludes ring action.
- **Why nothing reads it.** The rafter lines are cut at the kink, so no doubled bay appears. The carried-side rule reads a side only when a member runs on past its end, and none does here.

**Who can reach it.** An agent driving the MCP tools cannot, because frames are generated whole. An author writing design.json by docs/DESIGN-DOC.md can, because that document says `frame.counts` is "reporting metadata; variant A need not supply them".

**End lines, with counts removed:**

| Deletion | Total | Uncovered sides | Reading |
|---|---|---|---|
| Cone base ring `ring-1` | 0.9996, accepted | 16 base-edge sides (arcs of 1.18 m) | Ambiguous. The judge reads a support as "a wall under the edge", so a sheet edge on a wall could be honest. |
| Form-found four-edges edge rib `rib-1` | 0.9781, accepted | 6 boundary sides on the supported edge | Same reading as the cone. |
| Free edge rib `rib-1` or edge purlin `purlin-7` | 0.6555, rejected | — | Rejected by load-path (5 free ends). |

**Proposed fix (narrowest I measured).** In `lib/frame.mjs uncarriedSides`, also treat two kinds of panel side as frame lines that must be covered whether or not a member runs past their ends:

- **(a)** A side that lies on the skin's own edge (`edgeLines`, within the support tolerance).
- **(b)** A seam across a fold the surface itself defines: a profile joint with a tangent break over `kink_deg`, or a cage crease edge.

**Effect on honest documents.** With a 10 mm cover test, and mean-plane dihedrals over 30 degrees standing in for (b):

- **Honest exports: nothing is refused.** Free, form-found four-edges, cone, drum, vault, guide box, entrance, creased roof and the pavilion lever each read **0 bare edge sides and 0 bare fold seams**.
- **The mutants are caught:** drum 16 fold seams, cone 16 edge sides, form-found and Free 6 each.
- **Why the fold must come from the surface.** Box and entrance carry mean-plane dihedrals up to 36 degrees at rounded corners, which are not folds. Honest smooth exports carry bare interior seams of 9 to 10 degrees (section 3a), so a dihedral threshold would be wrong; the fold has to be the surface's own.

**Not checked.** I did not run the fixture bases. DESIGN-DOC's vault fragment has its edge sides on members, so docs.test.ts's pinned 0.5120 should not move. fs-judge30's end-stretch proposal would also catch these cases, but it reads the fragment's `rib-1-2`, which has no purlin on its right side.

### 3. Low (judge). On cages, a lowered purlin record removes the widest-bay floor down to the measured parallel bay

This answers item 3 of the brief: the max(measured, recorded) floor can hide part of a wider bay, on cages only. `v/item3.mjs` lowers `frame.rules.purlin_spacing_m` and `spec.frame.purlin_spacing_m` to the least value the record share still accepts, which is (measured − 0.02) / 1.25:

| Design | Product record | Measured | Lowered to | Result |
|---|---|---|---|---|
| Entrance | 0.931 | 0.667 | 0.517 | Accepted at 0.9747, unchanged; the floor on **84 purlin stretches** drops from 0.931 to 0.667. |
| Box | 0.982 | 0.875 | 0.684 | Accepted; 60 stretches lose width. |
| Trunk | 0.818 | 0.731 | 0.569 | Accepted; 186 stretches lose width, and the worst purlin stress falls from 7.0 to 6.4 MPa. |

On patch, form-found, vault, cone, roof and pavilion no width falls. No verdict moved, and only an author editing the record can reach this.

**Why it matters.** fs-judge30 states that the product's cage record is the widest face mid-line bay, which the judge's own reading under-reads, so the record is the only figure for that bay.

**Fix.** On a cage, the judge measures the widest face mid-line bay itself from the cage faces, the reading the product records, and floors at that.

### 4. Low (judge). Other object forms of a second cage copy still pass the preview's one-copy rule

`v/pv.mjs` splices changes into the guide box's `preview-data` and reads `previewCage`. These pass with `failed: []`:

- `[{a,b,c}]` objects (renamed fields)
- three axis arrays (`xs`, `ys`, `zs`)
- plan pairs beside a `heights` list
- strings `"x y z"`

These are caught: `{x,y,z}` objects, `{n, p:[...]}` objects and millimetre triples.

**Fix.** An allow-list for the payload's top-level keys. Any other key fails.

## 3. The open items of fs-judge30 (brief item 1)

**(a) Every record rewritten: an honest smaller frame, so no fix is proposed.** On the Free recipe minus `rib-4`, with rules, spec and counts rewritten to the frame as built (2.232 m bay, 6 ribs), the design is accepted at 0.9771. The form-found four-edges minus `rib-4`, rewritten the same way, is accepted at 0.9781.

**The seams.** The deleted line leaves seams with no member behind them. The honest product exports carry the same kind:

| Export (`FOLD=-1 v/sides.mjs`) | Bare interior seams |
|---|---|
| Free recipe | 4 |
| Form-found four-edges | 10 |
| Vault | 35 (panels 1.5 m between ribs at 3 m) |
| Free mutant | 10 |
| Form-found mutant | 16 |

**Everything else holds.** Every corner stays on a purlin crossing. On Free under robotic-forming the purlins are arches, so no row depends on the rib bay.

**(b) End lines and joint rings with the counts removed: reachable by an author.** The joint ring is a wrong design (finding 2). The edge lines are ambiguous and are caught by the same fix.

**(c) Cage spacing compares only the largest bay: closed by other rows on what I measured.** `v/cagedel.mjs` deletes single members with `frame.counts` removed:

| Cage | Deleted | Accepted | Refused by |
|---|---|---|---|
| Guide box | all 101 | **0** | panel-support 70, connections-listed 31 (as fs-judge30 states) |
| Entrance | every third, 61 | **0** | panel-support 42, connections-listed 18, load-path 1 |

## 4. fs-fix27 (brief item 2)

**The supports and spans are as built.** Under `supports low` the jambs are held only at their feet, by the ground, where they really are (all supports at z ≤ 0.01 m). The ring purlins end on the jamb posts and are read at level 1, held at every rib. Their end stretches from jamb to first rib are 1.29 to 1.33 m (191734), and the other stretches run rib to rib. These are the spans as built.

**The named totals equal check-run.** I followed all three replies:

| Run | Reply names | Following it | check-run |
|---|---|---|---|
| 191734 | 0.9743 | 0.9743 | 0.974 |
| 193103 | 0.9764 | 0.9764 | — |
| 195306 | 0.8884 | 0.8884 | — |

The same form is accepted at widths whose head fails (finding 1), so `supports low` on such a pavilion should be accepted only once the head is read.

**blocked.md item 1 (conservative perimeter reading): confirmed.** The 191734 replay reads 0.7019 under `perimeter`.

**blocked.md item 2 (supports in mid-air on an opening head): not reached to an acceptance.** Five `perimeter` cages whose opening reaches the ground all read 0.7019 to 0.7111, limited by prelim-purlin-deflection:

| Cage under `perimeter` | Total |
|---|---|
| Entrance recipe | 0.7065 |
| Entrance, purlins 3 m | 0.7065 |
| Whole y0 wall, [3,2,1] | 0.7111 |
| Whole y0 wall, [3,2,1], ribs and purlins 3 m | 0.7078 |
| Whole y0 wall, [3,2,2] | 0.7019 |

The judge does count head supports as grounded (supports-grounded, the `perimeter` loop rule), so if item 1 is relaxed, item 2 becomes live: a lintel held as a footing.

## 5. Pilot refusals (brief item 4)

`v/item4.mjs` measures each export independently, by the nearest member path vertex on 2,048-point centre isolines, which is not the judge's reading:

| Run | Largest rib bay | Largest purlin bay | Spec bound (rib, purlin) |
|---|---|---|---|
| free-B-005926 | 1.563 m | 1.491 m | 1.0, 1.0 |
| free-B-185610 (form-found) | 1.211 m | 0.782 m | 1.0, 0.6 |
| free-B-233836 | 1.858 m | 1.425 m | 1.5, 1.0 |

The judge's `frameSpacing` agrees with these to within 2 mm. Each document breaks the spec's own upper bound, so these are **true refusals**.

## 6. Product total against check-run (brief item 6)

| Design | Product reply | check-run --suite design |
|---|---|---|
| Free patch (robotic) | 0.9776 yes | 0.978 ACCEPT |
| Form-found four edges (robotic) | 0.9785 yes | 0.979 ACCEPT |
| Cage guide box (robotic) | 0.979 yes | 0.979 ACCEPT |
| Entrance (robotic) | 0.9747 yes | 0.975 ACCEPT |
| Full-height entrance at [3,2,4] (robotic) | 0.971 yes | 0.971 ACCEPT |
| Extruded trunk with limb (robotic) | 0.9639 yes | 0.964 ACCEPT |
| Creased roof (robotic) | 0.9742 yes | 0.974 ACCEPT |
| Vault (extrude, conventional) | 0.9996 yes | 1.000 ACCEPT (check-run prints three decimals; 0.9996 rounds to 1.000) |
| Pavilion 191734 with `supports low` (robotic) | 0.9743 yes | 0.974 ACCEPT |
| Pavilion at box x 12 m (robotic, finding 1) | 0.8731 yes | 0.873 ACCEPT |

All ten agree.

## Judge gaps

- **A rectangular portal** (jamb, head, jamb) is read as an arch, so its head is never read in bending (finding 1).
- **A surface-defined fold, and a skin-edge side, with no member along them** are unread when no member runs past their ends and no count is recorded (finding 2).
- **A cage's widest mid-line bay** is known only from the record (finding 3).
- **The preview's one-copy rule** has gaps for renamed fields, split axes and strings (finding 4).
- **`perimeter` head supports** count as grounded; this is held only by the conservative level-0 rule (section 4).

## What I could not verify, or did not do

- **Browser check of the cage preview (brief item 5).** No repository test uses a headless browser: there is no playwright, puppeteer, chromium or headless in `packages`, `judge`, `tools` or package.json. I did not toggle the checkbox or check colour modes or the 375 px width. Statically, the guide box page has `<input id="cage" type="checkbox" checked>` in its label, `@media(prefers-color-scheme:dark)` twice and `@media(max-width:480px)` once, and previewCage reads `failed: []`.
- **The fixes I propose:** not run on fixtures or a sweep. Neither were mutate, the selftest or the full product suite (the brief excludes the last two).
- **The tributary of the head in finding 1** is bracketed at 1 to 2 m, not taken from the judge's row. The 12 m case fails at the lowest value.
- **The judge's gap for panel edges on an opening** (the inward-bowing jamb chord from s18): not re-measured on [3,2,4].

## Side effects of this review

- **Files written.** This report, plus `.agent-work/review-s19/progress.md` and `.agent-work/review-s19/v/` (24 MB including workspaces).
- **Files read outside the worktree.** The pilot exports and transcripts under `~/Worktrees/framespec-scratch/pilot/`, read only.
- **check-run's side effects, moved.** check-run created `judge/.scratch/` and `.agent-work/judge-preview-fixture/` (both gitignored). I moved them to `.agent-work/review-s19/trash/side-effects/`. The selftest cache was moved back for the check-run of the 12 m pavilion and then returned to trash.
- **Two slips, both moved or noted.**
  - My first write of this report went to `review/s19-validator.md` in the parent folder of the worktree, outside the worktree. That 11-byte placeholder, and the directory it created, are moved to `.agent-work/review-s19/trash/misplaced/`.
  - I removed one 4-byte marker file of my own (`v/cr-done.txt`) with `rm -f`. Nothing else was deleted.
- **Processes and git.** Every server and check-run I started has exited. No git command that changes anything was run.
- **For the orchestrator.** Three zsh loops of another session are running here: pids 8376, 8402 and 8752, each `until ! pgrep -f "check-run.mjs --suite design"`. They match their own command line, so they will not exit (the pgrep self-match stall). I did not touch them.
