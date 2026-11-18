# Stage 18 validator report: Framespec at 351f442 (goal wave 2, second review)

**Score: 7 / 10.** Review s17 findings 1 to 6 are fixed by my own measurement: findings 1 and 5 on synthetic members, findings 2 and 3 on the s17 pavilion layouts replayed over stdio, and finding 6 on its two selectors. The meeting-point reading closes the bisector move at 20, 26 and 29 degrees, and the product's reported total equals check-run on all ten exported documents I scored. Crease seams, one-tolerance records and the stub attack on carried sides are each rejected by at least one critical row. The score is 7, below review s17's 7.5, because of two findings that both reach a documented recipe. The first is an accepted wrong document (high):

- **A whole rib deleted from the Free recipe is accepted.** With `rib-4` deleted end to end, the Free patch is accepted at 0.918 by check-run itself, even though the document's own `frame.counts` and `layout.u_stations` still state seven ribs (finding 1). This is the known open item, now shown on a recipe and on a rib.

The second is medium:

- **The product's cell test misses an 11 mm sag.** It reads 0.6 mm on a cage panel that stands 11.4 mm off the skin. As a result the remedy the entrance note names ([3,2,3] to [3,2,4]) produces a design rejected on panel-surface-deviation, and the score's fix text then gives advice that cannot be applied to a cage (finding 2). This fails safe, because the judge rejects the design.

The 10.9 mm sag at extrusion-base corners is a reading of the faceted model, not a false acceptance (section 3, item d).

All figures were taken in the pinned worktree with Node 25.9. In this report `v/` means `.agent-work/review-s18/v/`. Product calls were driven over stdio by `v/drive.mjs`, one server per case, killed at the end of its case; the call lists are in `v/calls/` and the full replies in `v/out/`. Mutants were scored through the judge's own `loadContext`, `runCheck` and `aggregate` (`v/lib.mjs`), one row or the whole design suite. check-run was run one document at a time, with no other check-run of mine beside it. During its first call, two small single-panel probes of mine (`v/p130*.mjs`) and another session's stage suite were running. That first call ran the cached fast selftest (237 s, 2.4 GB peak). The lock was intact: every verdict is ACCEPT or BELOW, with no instrument line.

## 1. Review s17 findings rechecked

| s17 # | Case | At 351f442 (my measurement) |
|---|---|---|
| 1 | Point moved along the bisector | **Fixed.** `v/item1.mjs` uses two straight CHS88.9 members. With the record laundered to the angle the old reading gave, every case reads **member-clearance 0, `false_nodes` 1**, and the judge reads the true angle, whether the record is the only connection or sits beside an untouched joint: 26 degrees moved 16 mm (old reading 30.64), 29 degrees moved 5 mm (30.61), 26 degrees moved 9.9 mm, and 20 degrees moved 9.9 mm. The 35-degree control with an honest record reads 1. |
| 2 | Named remedy that fails member-clearance | **Fixed for member-clearance.** Each named change says "frame only, no panels laid". On the full-height entrance (div 3-2-3, `y0-1-0..2` removed), the note names `[3,2,3] to [3,2,4]`; applied, that reads member-clearance 1. Finding 2 covers the panel row it then fails. |
| 3 | Pilot pavilion reply names nothing | **Fixed** (`v/out/s17.json`, `v/out/p322.json`). On 3-2-1 with `y0-1-0` removed, the first pair is alongside (E0-12 and x0-0-0:s1); the note names `[3,2,2]` (41.3 degrees) and `[3,3,1]` (33.4 degrees). On 3-2-2 with `y0-1-0` and `y0-1-1` removed, it names `[3,2,3]` (39.8 degrees) and removing only `y0-1-0` (41.3 degrees). The entrance recipe (3-2-3, two cells) is accepted at 0.9747. |
| 4 | Real gap at creases | **Fixed.** On the accepted creased roof recipe, `divergence` and `kink-angle` read 1. The panel sides lie on the skin (section 3, items b and d). |
| 5 | Exact 30 degrees and the short member | **Fixed.** Through the product's `recordNodes`, 30 and 30.00001 degrees both record `{30, 0.182}` and the judge reads them true (row 1). A 25+25-degree pair with an SHS150 stub of 0.05, 0.1, 0.149, 0.2 or 0.3 m records `{50, 0.161}`, true (row 1). |
| 6 | Crease selectors | **Fixed.** `crease: ["*"]` is refused ("the selection leaves no edge with a selected face on one side and a live unselected face on the other"). `top-9-9` on a 3 x 3 roof names `top-2-2`, `top-1-2` and `top-2-1`. |

## 2. Findings, most serious first

### 1. High (judge; known open item, now on a recipe). A whole rib deleted from the Free recipe is accepted at 0.918

The brief's open item is `reference-free` minus `purlin-4` (0.974). I built the Free recipe over stdio (`v/calls/free.json`; 7 ribs and 7 purlins, 40 double panels, 0.9776 accepted) and deleted `rib-4`, its 6.69 m middle rib, together with its connection entries (`v/del.mjs`):

| Mutant | Total | Rows under 1 (besides the usual connections-resolved, developable-share and unique-types rows) |
|---|---|---|
| minus `rib-4` | **0.9179, accepted** | connections-listed 0.857 |
| minus `purlin-3` | 0.769 below | panel-support 0.5 (4 panels) |
| minus `purlin-4` | 0.569 below | panel-support 0 (8 panels) |
| fixture `reference-free` minus `purlin-4` (`v/del3.mjs`) | **0.9145, accepted** | connections-listed |
| fixture `reference-free` minus `rib-4` | **0.9145, accepted** | connections-listed |

The rib mutant was confirmed through the real acceptance path: `node judge/check-run.mjs --suite design --input v/out/free-minus-rib4.json --profile robotic-forming` gives **0.918 ACCEPT** (mean 0.974 x factor 0.94, limited by connections-listed).

The two builds react differently to the purlin deletion because of their panel layouts. The recipe build lays 40 panels and the fixture 36. On the recipe build, `purlin-4`'s line carries panel corners that sit on no rib, so panel-support catches it. On the fixture, every corner on that line is also on a rib. In my mutants I also removed the deleted member from the connection records, which gives connections-listed below 1; the brief's 0.974 is presumably the same deletion with the records left in place.

`v/del2.mjs`: 24 panel corners and **12 panel sides** (P13, P14, P16, P18 to P23, P25, P27, P28) lay on `rib-4`. Every corner is also on a purlin crossing, so panel-support reads 0 unsupported. The 12 sides are not on a "frame line" in fs-judge26's sense, because no member runs on past any of their ends. The resulting document is self-contradictory:

- `frame.counts` reads `ribs: 7`.
- `frame.layout.u_stations` lists seven stations.
- `spec.frame.rib_spacing_m` is 1.2.
- The members hold six ribs, with one bay of 2.23 m.

Whether an unbacked 1.1 m panel seam is buildable is the open question fs-judge27 raised. The judge already accepts unbacked seams inside bays on shells. What is certainly wrong is that the accepted fabrication document does not describe the frame its own spec and layout state.

**Fix (judge).** Add a consistency reading of the stations:

1. Rebuild the expected station count from `spec` and the surface.
2. Compare it with `frame.counts`, `layout.u_stations` and `layout.v_stations`, and with the members found along each station line.
3. Score a station line that carries no member as a false record (critical).

fs-judge27 rejected spacing as editable. No design check reads `spec_hash` today (only `checks/stage/catalog-contract.mjs` mentions it), so this fix holds only if the judge also recomputes `spec_hash` from `spec`, or rebuilds the stations from the surface and the spec. **That is an assumption I did not test.** Short of it, comparing `frame.counts` with the members still catches the plain deletion shown here.

### 2. Medium (product). The cage cell test reads 0.6 mm on a panel 11.4 mm off the skin, so a named remedy leads to a rejected design with fix text that cannot be applied

The full-height entrance note names `divisions [3,2,3] to [3,2,4]`. Built over stdio (`v/calls/rem324.json`), it reads **0.7248, limited by panel-surface-deviation** (check-run 0.725 BELOW), as RECIPES.md line 55 says. The cause lies in the product, not in the remedy search:

- P130 and P129 (faces `y0-2-2` and `y0-0-2`, one cell spanning the whole face height beside the opening) read 17.2 mm in the judge's row.
- A dense whole-skin closest-point reading of P130 gives 11.4 mm (`v/p130b.mjs`), so the panel really is past the 5 mm tolerance.
- The product's own cell test, `gridDeviation` (normal component at the cell's uv samples), reads **0.6 mm and 0.8 mm** on the same cells (`v/p130.mjs`). So the frame never refines that edge class.
- The grid nodes agree with the judge's limit points to 0.00 mm. The disagreement is in the between-node reading.

RECIPES.md line 40 states that "A cell off the surface by more than 0.9 of the tolerance ... makes the frame refine its whole edge class", which is false for these cells.

The agent is then misled twice:

- **The reply.** The design_score fix reads "use narrower panels across the curve or a curved panel kind". On a cage, panel width is set by the frame spacing, and P130 is already a double panel.
- **The remedy search.** It builds frame only, so its note cannot see the panel failure.

This fails safe, since the judge rejects the design.

P130's worst sample lies on its s = 0 side, which is the opening's jamb (`y0-1-2` is removed). This is the same between-node chord as item 3(d), here with no neighbour face to absorb it: there it bows outward into the void and is read, and at the jambs further down it bows inward and is not (judge gap below).

**Fix (product).** Make the cage cell test read what the judge reads: closest-point distance of the bilinear sub-cell samples to the skin, the same reading as `deviationOf`, rather than the normal component at the uv point. Add rem324 P130 as a test. Optionally, let the remedy search also lay panels, or say "panels not checked". Separately, the panel-surface-deviation fix text on a cage should name rib or purlin spacing.

### 3. Low (judge). The preview's "one copy" rule passes a second copy of the cage written as objects

`v/pv.mjs` splices changes into the box preview's `preview-data` and reads `previewCage`. These pass as one copy (`failed: []`):

- `node_marks` holding every cage vertex as `{id, at}`
- `extra: [{x, y, z}, ...]`
- `outline: [{v: [...]}, ...]`
- the cage vertices placed in `members[0].points`, an allowed path

A runtime could draw any of these instead of `.cage`. These are caught: a moved vertex (1 mm), a dropped irregular vertex, a rotated face cycle, `cage.nodes` holding triples, a `hidden` control, a renamed label, a control inside closed `<details>`, and a removed control. These pass, and fs-judge28 declares them for the browser review: `style="display:none"`, `aria-hidden` on the label, a label with `opacity: 0` from a style rule, and `onclick="return false"`.

**Fix.** Count any array of three or more objects whose numeric fields form triples (`at`, `{x, y, z}`) as a copy, and restrict `members[].points` and `panels[].points` to the lengths the document's own members and panels give.

### 4. Low (judge, defended in depth). The carried-side rule is satisfied by stubs

On the guide box, deleting `top-1-0:s1` reads panel-support 0.389 (4 uncarried sides; 0.729 below), as fs-judge26 states. Replacing it by 13 straight stubs of 0.12, 0.06 or 0.03 m centred on its path points (`v/stub.mjs`) gives **panel-support 1, 0 uncarried sides**. The document is still rejected at 0.553, by load-path (24 free ends, 11 unsupported members) and member-clearance. Nothing is accepted, but the row alone can be fooled by short members.

**Fix (optional).** Require a carrying member to run at least the side's chord, or a quarter of it, within tolerance.

## 3. What is new, under attack (item 2)

- **(a) The meeting point and the zone.** Item 1 above. The product's records at the true vertex are true for 20 to 35 degrees, and pairs under 30 degrees are still rejected as overlaps. I did not build a pair that meets twice inside the 2-tolerance stretch, or a turn-back between 29.8 and 30 degrees (fs-judge27's listed fixture gaps).
- **(b) Creases as folds.** On the accepted roof recipe (`v/crease.mjs`, flat panel P10 on the lid's crease side):
  - Seam opened 3 or 5 mm: total 0.555, rejected by cage-watertight 0. divergence stays 1 at 5 mm and reads 0.398 from 6 mm (limit 6 mm).
  - Hinged about the crease side by -3, 3 or 10 degrees: rejected (watertight 0, divergence 17 to 58 mm, panel-surface-deviation 0.398, and kink-angle 0.92 to 0.40).
  - In each of those mutants a single panel was edited, so cage-watertight decided the case. To isolate the fold reading, `v/crease2.mjs` moves the two shared crease nodes identically in all six panels that hold them (P3, P10, P11, P169, P183 and P184), which keeps the seams closed:
    - 4 mm in the lid plane: accepted at 0.959, inside the 5 mm tolerance by design.
    - 8 mm in the lid plane: 0.688 rejected, by panel-surface-deviation 0.390, divergence 0.398 and **kink-angle 0.396** (fold departure 7.1 degrees).
    - Along the lid normal, 4 mm gives 0.952 accepted (kink-angle 0.64) and 8 mm gives 0.689 rejected.
  - The fold reading therefore takes part, alongside panel-surface-deviation. No creased design with an open seam, an off-fold panel or a fold moved past tolerance was accepted.
- **(c) Carried sides and one-tolerance records.** For carried sides, see finding 4. For one-tolerance records (`v/trim.mjs`), E12-13 on the guide box trimmed by 9 mm is accepted (inside the 10 mm tolerance, by design). Trimmed by 11, 15 or 19 mm, it is **rejected** at 0.72 to 0.73 (load-path 0.396) with its record moved to the gap's middle, and at 0.55 with the record left at the vertex. The record no longer bridges.
- **(d) The 10.9 mm sag.** It is a reading of the faceted model, not a false acceptance. I rebuilt the creased branch at fs-fix22's calls (`v/calls/branch3.json`, ribs 3 m: 0.7322 below on prelim-purlin-deflection, as fix22 states) and measured every panel side between nodes (`v/sag.mjs`, `v/sag3.mjs`):
  - 16 sides have a chord 10.9 mm from the face's boundary curve (7.3 mm at ribs 1.5 m).
  - Each is a seam between two roof cells in the same plane (P137 on `top-0-0` with P147 on `top-1-0`, and so on), next to the extrusion base, where the face boundary bows in-plane.
  - The chord midpoint is **0.00 mm from the skin** (whole-skin closest point), and 10.9 mm from its own face only because it lies on the neighbour face.
  - The member along that line (E17-21) runs through the same nodes, 0.0 mm from the chord, so seam, member and panels agree.
  - Every fabricated point is on the surface. Only the line between two parametric faces moves, and nothing is built along that line except a member that follows the chord.
  - Ordinary accepted panels sag between nodes by up to 3.0 mm (box), 2.4 mm (roof), 2.5 mm (torus) and 3.1 mm (trunk).
  - **Where this does not hold: sides on an opening.** I also ran `v/sag.mjs` on the two accepted designs with an opening. The accepted entrance has 8 sides with chords 12.6 mm from the face boundary, all interior in-plane seams (skin 2.0 mm); no side on its opening edge exceeds 3.5 mm. The trunk has none over 3.1 mm. On the rejected [3,2,4] entrance, however, the jamb sides of P117 and P118 (`y0-0-0` s1, `y0-2-0` s0, both beside the removed `y0-1-0`) have chords 11.5 mm from the design edge. They lie 0.00 mm from the skin because they bow inward onto their own face. The panel edge then stops 11.5 mm short of the opening's designed edge, and no row reads it. Their mirror on the top row (P129 and P130) bows outward and is read (finding 2).
  - My open-edge flag pairs nodes by coordinates rounded to 1e-6 m, so it is approximate: it marks a few closed sides on the box as open.
- **(e) The preview cage.** See finding 3 for the seeded faults. Every product page I exported reads `failed: []` (box with 4 irregular vertices, branch with 16 irregular and 20 node marks, torus with 0, entrance with 8 irregular and 2 node marks). The pages carry `@media (prefers-color-scheme: dark)` twice and `@media (max-width: 480px)` once. **I could not do the browser check:** no repository test uses a headless browser (no playwright, puppeteer or Chrome in `packages`, `judge` or `tools`). Light and dark colour, the 375 px width, the toggle and console errors are unverified by me. An in-app browser was available in my session, but it is not a browser the repository's tests use, which is what the brief allows, so I did not use it.

## 4. Known open items (item 3)

- **A frame line deleted end to end:** confirmed, and wider than stated (finding 1). It is a rib on the Free recipe, at 0.918.
- **The full-height entrance's named change:** confirmed. [3,2,4] clears member-clearance and fails panel-surface-deviation at 0.7248. The cause is the product cell test (finding 2), not the remedy search, which says "frame only".

## 5. Product total against check-run (item 4)

| Design (robotic-forming) | Product reply | check-run --suite design |
|---|---|---|
| Free patch | 0.9776 yes | 0.978 ACCEPT |
| Form-found, four edges | 0.9785 yes | 0.979 ACCEPT |
| Cage box (guide) | 0.979 yes | 0.979 ACCEPT |
| Torus [3.5, 1.5] | 0.9764 yes | 0.976 ACCEPT |
| Entrance (3-2-3, two cells) | 0.9747 yes | 0.975 ACCEPT |
| Full-height entrance | 0.5215 no | 0.521 BELOW (member-clearance) |
| Its named change [3,2,4] | 0.7248 no | 0.725 BELOW (panel-surface-deviation) |
| Trunk (extruded, limb) | 0.9639 yes | 0.964 ACCEPT |
| Creased roof | 0.9742 yes | 0.974 ACCEPT |
| Creased branch, ribs 3 m | 0.7322 no | 0.732 BELOW (prelim-purlin-deflection) |

All ten agree. My in-process judge harness gave the same totals on every document it scored.

## 6. RECIPES.md over stdio (item 5)

The entrance, the trunk with a limb, the creased roof, the box, the torus, Free and the four-edges form-found were each replayed from an empty workspace. Every Totals line and every figure I checked matches:

- Entrance: 183 members, 2111.72 kg, 222 panels, 42 types, note smallest 39.8 degrees.
- Trunk: 258 members, 3488.38 kg, 480 panels, 131 types.
- Roof: 165 members, 2356.81 kg, 244 panels, 45 types, 4.2 m lid.
- Full-height entrance: 0.5215, 25.6 degrees, [3,2,4] named, then 0.7248.

The replies and docs mislead in these places:

1. **Cage recipe, line 40.** The claim that a cell more than 0.9 of the tolerance off the surface refines its edge class is false on rem324 (finding 2).
2. **The fix text after the named change.** The panel-surface-deviation fix ("narrower panels ... or a curved panel kind") cannot be applied to a cage. The entrance paragraph's "read the whole card after each change" is the only guard.
3. **Not replayed.** I did not replay the trunk's "limb from top-1-1.e1.0 ... 0.4854" or the region's "two entries ... 0.6951" side claims.

## Judge gaps

- **A station line with no member.** It is unread when the corners stay on crossing members (finding 1). `frame.counts` and `layout.*_stations` are not compared with the members.
- **Stubs satisfy the carried-side rule.** Only load-path holds that case (finding 4).
- **A second cage copy written as objects** passes the preview's one-copy rule (finding 3).
- **Panel edges on an opening.** A chord that bows inward at an opening is unread, so the edge can stop short of the designed edge (11.5 mm on the jambs of the [3,2,4] entrance, which is rejected for other reasons). A chord that bows outward is read. Proposed reading: for a side with no neighbour panel, the distance from the design edge curve between the nodes to the chord.
- **Fixture gaps listed by fs-judge27,** still open and not built by me: a double meeting, a coarse hook, and a turn-back between 29.8 and 30 degrees.

## What I could not verify, or did not do

- **The browser check of the cage preview** (colour modes, 375 px width, toggle, console): no repository test uses a headless browser.
- **Fuzz frames:** not run, because of the memory limit.
- **The full product suite, selftest, lint and mutate:** not run, by the brief. check-run's cached fast selftest ran once, as part of item 4.
- **Item 2(a) beyond the s17 geometry:** the double meeting and the near-floor turn-back were not built.

## Side effects of this review

- **Files written.** I wrote `review/s18-validator.md` and files under `.agent-work/review-s18/v/` (about 21 MB, including workspaces).
- **Files read outside the worktree.** I listed the directory `~/Worktrees/framespec-scratch/` once, while looking for a headless browser, and read the brief and `replay.mjs`, as the brief allows.
- **Files moved.** check-run created `judge/.scratch/` and `.agent-work/judge-preview-fixture/` (both gitignored). I moved them to `.agent-work/review-s18/trash/side-effects/`.
- **Checks.** Nothing was deleted. `git status --porcelain` shows only this report. Every server and check-run process I started has exited. The selftest cache was moved back for the one check-run of the rib mutant, then returned to trash.
