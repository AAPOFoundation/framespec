# Stage 17 validator report: Framespec at 2909bb2 (goal wave 2)

**Score: 7.5 / 10.** Every review s16 reproduction that was claimed fixed is fixed by my own measurement, and the node rule holds against every falsified or misplaced record I wrote except one. The product wrote no record the judge rejects on 27 random cage frames and on the patch, form-found, cage and extruded designs I built. The product's total equals check-run on all 13 designs compared, and the ring pilot can now be completed from the replies alone.

The score stays below 8 for four reasons:

- **The 30-degree floor can be evaded.** Moving a connection point up to about 16 mm along the bisector makes the judge read a 26-degree joint as 30.6 degrees, and the judge then exempts the full node zone (finding 1).
- **A named remedy that does not clear.** The product's under-30-degree clash note names a change that, once applied, still fails member-clearance (finding 2).
- **A working fix that the pavilion reply never names.** On the pilot pavilion layout the product has already built and checked a fix, but its reply names nothing, because the first clashing pair it reports is an alongside pair (finding 3).
- **Crease gaps are partly real.** The divergence reading on creased designs is partly a real 30 to 42 mm gap, and it must survive the judge fix now being built (finding 4).

All figures were taken in the pinned worktree with Node 25.9, at load averages of 5 to 21 from other sessions. In this report, `v/` means `.agent-work/review-s17/v/`. Product calls were driven over stdio by `v/drive.mjs`, one server per case, each stopped at the end of its case; the call lists are in `v/calls/` and the replies in `v/out/`. Mutants and single rows were scored with the judge's own `runCheck`, `aggregate` and `loadContext` (`v/score.mjs`, `v/mc.mjs`). "check-run" means `node judge/check-run.mjs --suite design --input <export> --profile robotic-forming` (or `all`). Scratch is about 35 MB.

## 1. Review s16 reproductions rechecked

| s16 # | Case | At 2909bb2 (my measurement) |
|---|---|---|
| 1 | Bulge between untouched seams | **Fixed.** On the guide cage box (`v/mut.mjs bulge`), every panel bulged 5.4 mm gives 0.968 (accepted, inside the 0.5 mm margin by design); 5.6 mm gives **0.567 rejected**, and 10 mm gives 0.558. A single panel (P50) at 5.4 mm gives 0.972; at 5.6 mm or 12 mm it gives **0.727 rejected**. The cut lands at 5.5 mm as fs-judge24 states. |
| 2 | Form-found panels at 0.24 m against 0.3 m | **Fixed.** The fix20 PAVILION shape (edge_q_ratio 0.8, `v/calls/pavff.json`) reads **0.687 rejected, limited by panel-bend-radius** (product and check-run), and the reply names `raise edge_q_ratio from 0.8 to 1`. |
| 3 | CHS and SHS pavilion pair (div 3-2-2, `y0-1-0` removed) | **Fixed.** CHS88.9 frame: **0.971 accepted** (was 0.560). SHS100/SHS75 frame: 0.968 accepted. Each writes four node records (41.3 and 57.9 degrees), and all four agree with the judge's reading (`v/nodes.mjs`). |
| 4 | Torus body size | **Fixed.** `torus_m [3, 1]` replies `limit_body_m [6.617, 6.617, 1.333]` with a note giving the inversion formula. Following that formula literally (`torus_m [3.426, 1.5]`) gives a body of 7.988 x 2.000 m, accepted at 0.976. Panel grid bounds of `[3.5, 1.5]` measure 8.12 x 2.00 m, matching its reported body. |
| 4/3 | The 612-panel refusal | **Fixed as a refusal.** div 3-2-1 with `y0-1-0` removed now builds 612 panels and scores in 6.2 s, at 0.547, rejected on member-clearance. Finding 3 covers what its reply says. |
| 5 | Whole-skin closest point | Not re-measured. fs-judge24 states the fix, and I did not repeat `flat3.mjs`. |

## 2. Findings, most serious first

### 1. High (judge). A connection point moved along the bisector turns an under-30-degree joint into an exempt node

`member-clearance` reads the pair angle from `c.at`, the connection's own point. It accepts any point that lies within `node_tol_m` (10 mm) of each member's polyline, and it then exempts the pair zone around that point. If the point is moved forward along the bisector of the two members, both members stay within 10 mm of it, but the angle read from it opens up. `v/synth.mjs` builds two straight CHS88.9 members leaving one point, with one connection there, and scores member-clearance alone:

| True angle | Undeclared | Record on a point moved along the bisector (`launder` in `v/attack-lib.mjs`) |
|---|---|---|
| 20 degrees | 0 | no point within 10 mm of both reads 30 degrees or more |
| 26 degrees | 0 | point moved 16 mm; judge reads **30.6 degrees**, record `{30.6, 0.179}` agrees; **score 1** (gap 0.5 mm) |
| 29 degrees | 0 | point moved 5 mm; judge reads 30.6 degrees; **score 1** |
| 35 degrees | 1 with record | (control) |

The result is the same whether the moved record is a second connection beside an untouched one at the true vertex, or the only connection. On the product's 612-panel pavilion (`ws/pav321`), the same move on its 25.9-degree joint (E2-3 and y0-2-0:t1, moved 18.8 mm) is accepted as a valid node with a zone of 0.178 m, and no record reads false. That design still fails member-clearance on its alongside pairs, so I did not demonstrate a whole accepted document. I did not test whether `load-path` objects to an end 16 mm from its only connection; review s16 found that a record bridges up to twice the tolerance.

The rule's floor exists because overlap below 30 degrees is not taken to be fabricable. The two members at 26 degrees overlap to 0.198 m from the true vertex, and the laundered zone exempts 0.194 m of that.

**Fix (judge).** Read the pair angle and centre the zone at the members' own meeting point, not at `c.at`: the closest points of the two polylines, or the member end nearest `c.at`. Alternatively, mark a record false when `c.at` lies more than about 1 mm from that point. Add the 26-degree pair with a point moved 16 mm as a bad fixture.

### 2. Medium (product). An under-30-degree clash note names a change that, applied, still fails member-clearance

`acuteRemedies` (`packages/mcp/src/levers.ts`) counts a candidate as clearing when the frame's smallest recorded angle is 30 degrees or more. It never re-reads member-clearance. In fuzz case #17 (`v/out/fuzz3a.json`: box 9 x 3 x 3, div 2-3-2, `top-0-0` extruded 1 m at scale 0.6, SHS100/SHS75, ribs 2 m, purlins 1.5 m), the note names `divisions [2,3,2] to [3,3,2]` (smallest angle 31.2). Applied (`v/rem17.mjs`), the change gives member-clearance **0 with 12 pairs**, the first being E28-44 and top-0-0:s1 alongside, 17 mm deep. The new frame's own note then names nothing. Of seven named remedies across the 27 built fuzz frames, six clear member-clearance and this one does not.

The note's literal claim ("gives a frame whose smallest joint angle is 30 degrees or more") is true, but an agent reads it as the fix for the row.

**Fix.** Count a candidate as clearing only when member-clearance (the judge's row, or the product's own reading of it) reads 1 on the rebuilt frame. Otherwise state what remains, for example "clears the angle; an alongside pair remains".

### 3. Medium (product, pilot). On the pilot pavilion layout the reply names nothing, although the product has built a fix that clears

The pilot's first natural layout, the guide box with `remove: ["bottom-*", "y0-1-0"]` at div 3-2-1, is rejected at 0.547. Its `frame_set` note reads: "E0-12 and x0-0-0:s1 run alongside one another with no shared joint ... No change to the design was built and read again for this pair, so none is named." `clashNotes` reads only the row's first pair, and here that pair is an alongside pair, so the remedy search never runs. Run directly on the same document, `acuteRemedies` names `divisions [3,2,1] to [3,2,2]` (41.3 degrees) and `[3,3,1]` (33.4 degrees). Built over stdio, [3,2,2] is **accepted at 0.971**, with a 1.44 m high entrance (`ws/pav322c`).

`docs/RECIPES.md` (line 48) tells the agent instead that "removing all of y0-* clears it (0.975) and leaves no wall", which is not the requested entrance. Nothing in the replies or the docs states the rule the brief gives: one face removed with two or more height divisions clears, and a full-height opening does not.

What I measured over stdio (`v/out/pav*.json`):

| Layout | Entrance (limit surface) | Result |
|---|---|---|
| div 3-2-1, `y0-1-0` removed | full height | 0.547, alongside pair, nothing named |
| div 3-2-2, `y0-1-0` removed | 1.44 m high | **0.971 accepted** |
| div 3-2-2, `y0-1-0` and `y0-1-1` removed | full height (2.94 m) | 0.517, alongside pair, nothing named |
| div 3-2-3, `y0-1-0` and `y0-1-1` removed | **1.96 m high** | **0.975 accepted**, 222 panels |

The best entrance (div 3-2-3, two cells removed) is not mentioned anywhere.

**Fix.** Run the remedy search whenever member-clearance is 0 on a cage with removed faces, whatever kind the first pair is, and name the candidates that clear the row (see finding 2). Replace RECIPES line 48 with the 3-2-3 two-cell entrance and the rule above.

### 4. Medium (judge, for the crease fix in progress). Some divergence on creased designs is a real gap, not the declared fold

Both creased designs I built read 0.38 to 0.39 on kink-angle and divergence, as stated in the brief: `ext1c` (the 9 x 9 x 3 branch with its cap creased) and `crwall` (the open box with `crease: ["x0-*"]`). The kink is the declared fold (79.6 and 90 degrees). The divergence is not only the fold, however. On `crwall`, P72, a flat panel on x0-1-0, meets P120, a double panel on y1-0-0, along the creased vertical edge. The two panels share only their corners. Sampled along the edge, the flat panel's straight chord stands **28 to 42 mm** from the double panel's curved border (the judge reads 41.7 mm). The crease curve in the plane x = -3 is curved, and the flat panel cuts the chord.

A judge fix that exempts declared folds from kink-angle must keep divergence at those borders. Otherwise a creased design with a 42 mm open seam is accepted. The flat panels themselves lie on the skin: 0 mm by dense sampling of every face (`v/devcheck.mjs`).

**Fix (product).** At a creased edge, a flat panel needs its edge on the crease curve: give it a curved edge (single or double), or refine the cells along creased edges.

### 5. Low (product). Two kinds of joint get a node record that the judge reads as false

`node.ts` and the judge disagree in two places. In both, the product writes a false record, and the row scores 0 (`v/exact30.mjs`, `v/shortm.mjs`, synthetic straight members through the product's `recordNodes`). Both fail safe, by rejecting the design rather than accepting it.

- **A joint at exactly 30 degrees.** atan2 reads 29.999999999999993 degrees. `pairZone_m` tests `>= 30` with no 1e-9 allowance, so the product records zone 0.099 against the judge's 0.1817. fs-judge25's hand-off warned of this. At 30.00001 degrees the record agrees.
- **A member shorter than d0 from the joint.** At a 50-degree CHS pair joined by a 0.1 m SHS150 stub, the product drops the stub's angle-less pair and records zone 0.116. The judge counts that pair's ra + rb + tol (0.1605) and reads the record as false. With a 0.3 m stub the record agrees.

Neither case appeared on the cage, patch or form-found frames I built. 27 random frames gave 0 false records, as did all 8 records on the form-found pavilion.

**Fix.** Add the 1e-9 allowance in `pairZone_m`. Give an angle-less pair the zone d0 + tol in the record's largest zone, as definition 5 states ("otherwise").

### 6. Low (product). `crease: ["*"]` is accepted silently and creases nothing

Every live face is in the selection, so no edge has one face inside it and one outside, and the cage builds with 0 sharp edges and no note. The judge's `buildCage` does the same. The selector "top-9-9" is refused with "nearest live ids: top-0-0, top-0-1, top-0-2", which are the first ids, not the nearest. Every other extrude refusal I tried was refused with the right key and a usable remedy: `by_m` 0, `scale` 0, a split region, the whole cage, cancelling normals, 17 entries and a non-object entry (`v/refuse.mjs`).

## 3. The node rule under attack (item 2)

These cases were run on the CHS pavilion at div 3-2-2 (`ws/pav322c`, connection-13: the judge reads 41.298 degrees and a zone of 0.136 to 0.139 m), scoring member-clearance only (`v/attack.mjs basic`):

| Mutation | Row |
|---|---|
| as built | 1 |
| c13 record removed / all records removed | 0 (1 / 2 pairs) |
| angle +0.9 / -0.9 | 1 (inside tolerance, by design) |
| angle +1.1 | **0, false node** |
| zone 0.140 (upper + 0.9 mm) | 1 (the judge applies its own zone) |
| zone 0.1412 / 0.135 | **0, false** |
| record copied onto connection-1 (90 degrees) | **0, false** |
| record moved to connection-11 (on E12-13, 90 degrees) | **0, false** |
| record on a two-member duplicate at the same point, original stripped | 1 (true record, correct) |
| `node` a string | **0, false** |
| record with an extra key | 1 (judge ignores it; doc-wellformed not checked) |
| point moved along the bisector, under 30 degrees | **accepted (finding 1)** |

Alongside members fail in every layout where they occur (fuzz and pilots). A connection where one member ends and one runs through (connection-4, 57.9 degrees) is read and recorded correctly. I did not build a member that curves back inside the zone (see "What I could not verify").

**Product records (`v/fuzz3.mjs`, seed 5, 30 cases).** Random boxes with walls removed, a third of them extruded and some creased, framed with six section pairs:

- 27 built; 24 carry records.
- **0 false records and 0 undeclared acute joints.**
- 22 fail member-clearance, 21 of them with a joint under 30 degrees. These are frame-only documents.
- The patch (Free), form-found (pavilion, 8 records) and four cage designs built over stdio also carry no false record.

## 4. Extrude and crease (item 3)

- **Ids, order and sharp edges.** These equal the judge's `buildCage` exactly on every input both sides built. Over 1,600 random box and torus inputs with extrude (chained, tapered, negative `by_m`), remove and crease (`v/cagecmp.mjs`, three seeds), 594 built with identical face ids, vertex cycles, vertices (to 1e-9) and sharp lists. The other 1,006 were refused by both with the same refusal key. There were 0 differences.
- **Extruded designs over stdio.**
  - The branch (9 x 9 x 3, `top-1-1` up 3 m at scale 0.6): 660 panels, 0.970 accepted.
  - Two chained tapered extrusions: 564 panels, 0.973 accepted.
  - A porch (`y0-1-0` out 1.5 m): 950 panels, 0.537, rejected on an alongside pair, with nothing named.
  - On the two accepted designs, panel-surface-deviation reads 3.7 mm at worst, with no flat panel. I did not reproduce the 49 mm flat panel at the base of an extrusion: my extrusions produced only double panels.
- **Creased designs.** Both are rejected at 0.716 by divergence and kink (finding 4).

## 5. Product total against check-run (item 4)

| Design | Product (robotic-forming) | check-run |
|---|---|---|
| Free patch | 0.9776 yes | 0.978 ACCEPT |
| form-found pavilion, edge_q 0.8 | 0.6868 no (panel-bend-radius) | 0.687 BELOW (panel-bend-radius) |
| pavilion cage 3-2-1, CHS | 0.5467 no | 0.547 BELOW (member-clearance) |
| pavilion cage 3-2-2, CHS | 0.9709 yes | 0.971 ACCEPT |
| pavilion cage 3-2-2, SHS | 0.9683 yes | 0.968 ACCEPT |
| pavilion cage 3-2-3, two cells | 0.9747 yes | 0.975 ACCEPT |
| torus [3.5, 1.5] | 0.9764 yes | 0.976 ACCEPT |
| torus [3.426, 1.5] | 0.9762 yes | 0.976 ACCEPT |
| extruded branch | 0.9699 yes | 0.970 ACCEPT |
| extruded branch, creased | 0.7161 no | 0.716 BELOW (divergence) |
| two chained extrusions | 0.9728 yes | 0.973 ACCEPT |
| porch extrusion | 0.5374 no | 0.537 BELOW (member-clearance) |
| creased open box | 0.7157 no | 0.716 BELOW (divergence) |

All 13 agree. With `--profile all`, conventional-2026 reads 0.49 to 0.54 on every cage, limited by member-shape-allowed (splines), as expected.

## 6. Pilot tasks over stdio (item 5)

- **cage-ring.** An agent that reads "8 m across, 2 m thick" as `torus_m [3, 1]` gets a body of 6.617 x 1.333 m, with a note giving the inversion. Applying the note once gives `[3.426, 1.5]`: 7.988 x 2.000 m, 576 panels, **0.976 accepted** in about 21 s of calls. The replies do not mislead here.
- **cage-pavilion.**
  - The natural first try (div 3-2-1, one wall cell removed) is rejected, and the reply names nothing. The docs point to removing the whole wall (finding 3).
  - An agent that tries more height divisions by itself finds 3-2-2 (1.44 m door, accepted) or 3-2-3 with two cells (1.96 m door, accepted). An agent that follows the docs ends with no long wall, or with a full-height opening that fails with nothing named.
  - The `design_score` reply's member-clearance fix is the generic text "separate members outside their shared joint by their oriented outside section dimensions"; only the `frame_set` note names a pair.

## Judge gaps

- **Where the angle is read.** The pair angle and zone are read at `c.at`, which may sit up to 10 mm off each member, enough to lift 26 to 29 degrees over the 30-degree floor (finding 1).
- **The zone's contents.** The zone exempts whatever lies inside it. Its size assumes straight members leaving at the read angle, and nothing checks that a member does not turn back towards its partner between d0 and the zone radius (not tested).
- **Unknown keys in `node`.** An extra key in a `node` record is ignored by member-clearance. I did not check whether doc-wellformed reads it.
- **Divergence at creases.** It must stay critical across declared folds when the kink-angle fix lands (finding 4).
- **Not rechecked from s16.** The 19 mm load-path bridge, the deleted purlin, and the curvature read-out falsified by 4.5 %.

## What I could not verify, or did not do

- **A whole accepted document from finding 1.** The move is shown on member-clearance alone, on synthetic members and on the product's pavilion joint. I found no product design whose only clash is an under-30 joint, so I did not show a whole document accepted, nor what load-path makes of the moved point.
- **A member curving back inside the zone.** It was not built.
- **The 49 mm flat panel at an extrusion base.** It was not reproduced.
- **The s16 whole-skin closest-point fix.** It was not re-measured.
- **Fuzz scope.** Fuzz frames are frame-only, with no panels. Over stdio, panels were measured only on the 13 designs in section 5.
- **Agent runs and repository suites.** No live agent was run, and selftest, lint, mutate and the product tests were not run.
- **Timing.** All times are wall times under a load of 5 to 21.

## Side effects of this review

- **Files written.** I wrote `review/s17-validator.md` and files under `.agent-work/review-s17/v/`.
- **Files moved.** check-run created `judge/.scratch/` and `.agent-work/judge-preview-fixture/` (both gitignored). I moved them into `.agent-work/review-s17/trash/side-effects/`.
- **Checks.** Nothing was deleted. `git status --porcelain` is empty, apart from this report and the ignored `.agent-work/`. Every server and script I started has exited.
