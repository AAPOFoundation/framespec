# Stage 22 validator report: Framespec at 5734c5b (fs-judge35)

**Score: 6 / 10.** fs-judge35 closes both s21 findings for their reproductions. va2 to va5 and the four corner-supported Free patches are refused, with the controls and the known-goods unchanged, and the 15 edited suite cases still test their panel faults. The score rises only half a point because a sibling of finding 1 is open and the new rule brings a false refusal of its own:

- **Finding 1 (high).** Vault ribs past their limit are still accepted when purlins land on them. A vault whose length equals its rib spacing is accepted at 0.82 to 0.85 while fe3d reads its ribs at 1.06 to 1.34 under both joint models. In two of the cases the judge reads them right at 1.13 to 1.25 and the graded ramp passes them. In four, a numerical fault in the in-plane solve reads them at a tenth of their deflection. Both causes were open at 9980f80 as well.
- **Finding 2 (medium).** The new hard limit refuses cage tops that fe3d reads at 0.28 to 0.52. The Cage recipe enlarged to 10 x 8 m, accepted before, is now refused.

All figures were taken in the pinned worktree with Node 25.9. `v/` means `.agent-work/review-s22/v/`, which holds copies of the s21 tools (`drive.mjs`, `runset.mjs`, `p1.mjs`, `fe3d.mjs` and the rest) repointed at this tree, the call lists (`v/calls/`), the replies (`v/out/`) and the run logs (`v/runset*.log`). Product calls go over stdio to `packages/mcp/src/server.ts`, one server per call list. fe3d is s21's whole-frame linear analysis, read with bolted crossings (`hinge=1`) as the reference and with rigid crossings beside it. The judge at 9980f80, before fs-judge35, was extracted read-only by `git archive` into `.agent-work/review-s22/j998/`.

## (a) s21 findings 1 and 2 re-measured: both closed for their reproductions

`v/runset1.log`, product replies under the default profile of each call list:

| Design | s21 product reply | Now | Judge worst row | fe3d bolted / rigid |
|---|---|---|---|---|
| va4 (span 10, SHS75 ribs at 3 m) | 0.8509 yes | 0.7314 no, limited by deflection | rib-2-1 52.3 / 40 mm (1.31), pinned feet | 1.43 / 1.23 |
| va2 (span 14, SHS100) | 0.8234 yes | 0.7311 no | 1.25 | 1.22 / 1.11 |
| va3 (span 12, SHS100 at 4.5 m) | 0.9105 yes | 0.7376 no | 1.14 | 1.24 / 1.10 |
| va5 (span 13, SHS100) | 0.8695 yes | 0.7338 no | 1.004 | 1.06 / 0.95 |
| v12100 (known-good) | accepted | 0.9126 yes | 0.79 | 0.88 / 0.77 |
| fr10 (Free patch at 10 m, corners) | 0.9257 yes | 0.6019 no | purlin-5 8.01, roller ends on edge lines away from supports | 5.14 / 0.47 |
| fr8flat | 0.9796 yes | 0.6131 no | 4.06 | 2.74 / 0.58 |
| fr8 | 0.9778 yes | 0.6075 no | 4.04 | 2.49 / 0.20 |
| fr6s50 | 0.8924 yes | 0.6127 no | 7.77 | 4.32 / 0.36 |
| fr10p, freep (perimeter controls) | accepted | 0.9269, 0.9787 yes | 0.01, 0.00 | 0.01, 0.00 |
| Free recipe, cg2 (listed consequences) | accepted | 0.7141, 0.7292 no | 1.73, 3.87 | 1.05, 0.78 |
| cg2p | 0.9816 yes | 0.9816 yes | 0.86 | 0.64 |

## (c) The edited suite fixtures: they do not weaken what they test

`.agent-work/review-s22/fx.mjs` scores each edited case four ways, old and new judge against old and new case ops, with the fixture data the selftest uses (`fx.log`). The old case definitions come from `_suite.cases.json` at 9980f80.

- **The count is 15, not 16.** The diff against 9980f80 finds 13 `rationalise-*` cases plus the s16 3 mm and 10 mm pair with the added `frame.supports` op; no other `*.cases.json` file gained one. The PR body and `blocked.md` say 14 plus 2.
- **The added op is the perimeter, nothing more.** On `rationalise-s16-free-recipe` its 24 points equal, point for point, the supports the product writes for review s21's `freep` (the Free recipe with `supports: perimeter`). Every member end of the three bases lies on the patch boundary, so no interior node is held.
- **Every bad case keeps its seeded row and nearly its margin.** The totals move up by 0.0017 to 0.0027 (the frame rows that were a little under 1 now read 1), and `limited_by` is unchanged in every case: for example `rationalise-own-seam-7mm-robotic` 0.7086 before and 0.7109 after, still limited by `panel-surface-deviation`, and `rationalise-pose-turned-robotic` 0.6905 and 0.6932, still `divergence`. The smallest margin under the 0.79 bar is now 0.0676 (`rationalise-own-seam-5mm-robotic`, 0.7224).
- **Without the edit the cases would test nothing.** On the old corner supports the new judge refuses every case at 0.63 to 0.67, limited by deflection, so the bad cases pass for the wrong reason and the good ones fail; the edit is what keeps them about panels.
- **What is lost.** None of the panel cases now sits on a frame the product would produce from the Free recipe as documented, since that frame is refused; this is the listed consequence, not a weakening of the panel checks. The corner-supported frame itself is pinned by the new `fj35-free-patch-on-corners` case.
- **Cosmetic.** The two s16 `why` strings were joined without a separator ("accepted at 0.836 fs-judge35 (review s21 ...").

## Findings, most serious first

### 1. High (judge; reachable over MCP with defaults). Vault ribs past their limit are still accepted when lines land on them: the in-plane solve under-reads them up to 15 times, and where it reads them right the graded ramp passes them

**Reproduction.** These are the plainest vault form in the guide: `design_new` with `surface: {kind: extrude, arch: {span_m, rise_m}, length_m}` under the default conventional-2026 profile, then `frame_set`, `panels_set`, `design_score` and `design_export`. The only change from va4 is `length_m` equal to `rib_spacing_m`, so the vault has two ribs, both gable ribs with every purlin landing on them. Call lists are `v/calls/hv*.json`; logs are `v/runset3.log` and `v/runset4.log`.

| Design | Product reply | Judge's end rib (in-plane, pinned feet, landed) | Same stretch, sub-mm elements merged | fe3d bolted / rigid |
|---|---|---|---|---|
| hv10L5: span 10, rise 5, length 5, SHS75x75x4.0 ribs at 5 m | **0.8538 yes** | rib-1-1 5.8 / 40 mm (0.14) | 1.30 | **1.34 / 1.32** |
| hv10L45: length 4.5, ribs at 4.5 m | **0.8548 yes** | 0.13 | 1.18 | **1.18 / 1.18** |
| hv10L4: length 4, ribs at 4 m | **0.8548 yes** | 0.12 | 1.06 | **1.06 / 1.07** |
| hv7L3s50: span 7, rise 3.5, length 3, SHS50x50x3.0 at 3 m | **0.8261 yes** | 0.07 | 1.09 | **1.10 / 1.10** |
| hv14L45: span 14, rise 7, length 4.5, SHS100x100x5.0 at 4.5 m | **0.823 yes** | 1.25 (read right) | no sub-mm element | **1.16 / 1.17** |
| hv14L4: length 4, ribs at 4 m | **0.8246 yes** | 1.13 (read right) | | **1.05 / 1.06** |
| hv13L45: span 13, length 4.5 | 0.8691 yes | 1.01 | | 0.99 / 0.99 (control) |
| hv12L3, hv11L4 (span 12 and 11, SHS75) | 0.7366, 0.7925 no | 1.40, 1.40 (read right) | | 1.42, 1.39 (refused by span-depth, not by deflection) |

Both crossing models agree here, because these frames are one-way: the purlins span between two arches and nothing else holds them.

**Both are open at 9980f80 too.** The judge extracted from 9980f80 accepts hv10L5 and hv14L45 at the same totals, 0.8538 and 0.823. fs-judge35 did not open them; its rule does not reach them.

**Cause (a), numeric (`lib/prelim.mjs` with `lib/frame.mjs` `stretchPath`).** The arch path merges the uniform samples, the line's polyline vertices and each landing point's `s`, and drops only points within 1e-6 m of the last one kept. On the span-10 semicircle, six landing points fall 4 micrometres from a polyline vertex. Elements of 0.004 mm sit beside elements of 50 mm, and the banded elimination in `inPlaneSolve`, which does not pivot, loses the answer. `.agent-work/review-s22/ip3.mjs` replays the judge's own dumped input (`dump10.json`, made by an instrumented copy of the judge in `jdbg/`):

- as the judge solves it, hv10L3's end rib deflects 3.64 mm;
- with the six sub-mm elements merged (367 nodes in place of 373), it deflects 32.76 mm, against fe3d's 33.0 bolted;
- `ip2.mjs` solves an ideal semicircle with the same section and the same 13 loads at 33.2 mm.

This also under-reads every span-10 vault's gable ribs (va4's rib-1-1: 3.3 mm by the judge, 29.5 by fe3d). It predates fs-judge35 (it is in the fs-judge33 in-plane path), but it is what lets hv10L4 to hv10L5 through.

**How far it reaches.** `v/scan.log` comes from running the instrumented judge over every export in `v/ws/` and the 88 pilot exports, read-only. It lists each arch stretch whose reading rises above 1, and by more than 20 %, once sub-mm elements are merged. Outside the hv vaults it finds only fr8 (purlin-5, 2.80 to 3.88) and pilot free-B-151014 (purlin-5, 1.18 to 6.37). Both are already refused, and no accepted pilot design moves.

The fault does not need a landing point. fr8's purlin-5 has no landing loads (`dump-fr8.json`, `pts 0`), yet has six elements of 0.023 mm where uniform samples fall next to polyline vertices, and it reads 89.5 mm as solved against 124.0 mm merged. A footed stretch, the one the new hard limit trusts, is therefore exposed to the same under-read. Unfiltered on va4, va2 and v12100, no interior (footed) rib has a sub-mm element, but va4's gable ribs have six (0.084 as solved, 0.753 merged).

**Cause (b), rule.** fs-judge35's hard limit covers a footed arch only when no lines land on it (`footed` requires `!b.landing`). A gable rib carries its whole load as landing reactions, so it keeps the graded ramp, and the ramp passes it up to about 1.7 (s21 finding 1's arithmetic). hv14L45 is read right at 1.25 and accepted. The case with the fewest landing lines I built, hv12L3p4 (purlins at 4 m, four landing on each rib), reads 1.22 by the judge and 1.24 by fe3d. It is refused only because `panel-support` scores 0, not by the deflection row. The landed exemption was set because landed arches on cages over-read: s21's runset logs show footed landed stretches at 1.25 to 14.8 on cage heads (E23-24 on pavlow-191734, 1.25 against fe3d 0.46).

**Fix, proposed and not built.**
- For (a), merge path points closer than about 1 mm before the solve and snap each landing load to its nearest kept node; `ip3.mjs` is that merge.
- For (b), extend the hard limit to footed landed arches whose landing lines all span to another footed arch, which is the one-way case a vault's gable ribs are. Keep the ramp for heads over cage openings.
- The seeded fault is hv10L5 (once (a) is fixed it reads 1.30); the pair is hv14L45 (1.25, read right today), with hv13L45 as the known-good (1.01 by the judge, 0.99 by fe3d).

### 2. Medium (judge; new in fs-judge35). The hard limit refuses cage tops that fe3d reads at a quarter to half their limit: the Cage recipe at 10 x 8 m is now refused

**Reproduction.** These are the RECIPES.md Cage box (Free's calls, ribs 3 m, purlins 1.5 m) with one change each: `v/calls/hbox10.json` has `box_m [10,8,3]`, and `hbox50.json` uses SHS50x50x3.0 for both sections. The log is `v/runset2.log`, and the verdicts at 9980f80 come from the extracted old judge.

| Design | At 9980f80 | Now | Judge's worst row | fe3d on the same member, bolted / rigid | fe3d, frame's worst member, bolted / rigid |
|---|---|---|---|---|---|
| hbox10 | 0.8833 accepted | **0.714 refused**, limited by deflection | E17-18, a footed arch over 10.00 m, 54.0 / 40 mm (1.35) | 0.42 / 0.23 | 0.52 / 0.28 |
| hbox50 | 0.8282 accepted | **0.7184 refused** | top-1-0:s2 over 5.98 m (1.58) | 0.16 bolted | 0.28 / 0.14 |
| htrunk50, hent50 (Trunk and Entrance recipes on SHS50) | 0.7704, 0.7169 refused | 0.7093, 0.7156 refused | 1.79, 2.04 | | 0.76 / 0.20, 0.41 / 0.21 |

A cage top line that runs down the walls to ground supports at both ends, with nothing ending on it, meets the `footed` condition. Its in-plane reading ignores the crossing lines of the roof grid and the end walls, which carry most of the load, so on the same member it reads 3.2 to 10 times fe3d bolted. The footed rule was s21's own proposal (`jfix3`), and its 42-document measure held no enlarged or lightened cage, so neither that measure nor fs-judge35's sweep saw it. fs-judge35's comment and PR say the footed reading "tracks fe3d within 10 %". That was measured on vault ribs (s21) and does not hold on cage portals. The sweep missed this because every recipe cage uses CHS88.9x4.0 on a 6 m box and reads below 1. These are false refusals, outside the PR's listed consequences (the Free recipe and cg2). An agent that enlarges the Cage recipe, the first move an owner would ask for, is now refused and told to "hold it at more points or use a deeper section".

**Fix, proposed and not built.** Restrict the hard limit to footed stretches that are not part of a two-way arch grid. One test: no line crossing the stretch is itself an arch stretch on supports at both feet. A vault's crossing purlins are beams, so its ribs keep the limit; a cage top's crossing lines are footed portals, so it does not. Measure it on hbox10, va4 and hv14L45 together.

### 3. Low (product). A `frame_set` call ran over 8 minutes and never replied

`v/calls/hcg2-50p.json` is review s21's cg2p (cage [8,5,3], divisions [3,2,2], both long sides removed, `supports: perimeter`, ribs 2.5 m, purlins 1 m) with SHS50x50x3.0 in place of CHS88.9x4.0. `design_new` returned, then the server sat at 99 % CPU and 200 to 590 MB of memory in `frame_set` for 8 minutes with no reply. I stopped it by pid. The workspace holds `state.json` with no frame. A second run of `design_new` and `frame_set` alone (`v/calls/hcg2-50p-f.json`, `v/hcg2f.log`) was again at 100 % CPU and 433 MB with no reply after 90 s, and I stopped it by pid. Other builders' checks ran beside both runs. The guide promises a refusal beyond 20 s, and the same call list on CHS88.9x4.0 (cg2p) replies in 0.8 s. I did not find the cause.

### 4. Low (judge). The hard limit sits at ratio 1 with no allowance for the footed reading's 5 to 10 % under-read against fe3d bolted

| Design | Judge | fe3d bolted / rigid |
|---|---|---|
| v12100 | 0.79 | 0.88 / 0.77 |
| va5 | 1.004 | 1.06 / 0.95 |
| va4 | 1.31 | 1.43 / 1.23 |

The pinned known-good `good-fj35-vault-rib-just-within-limit` (0.9856 under fixture data) is in that band. Rebuilt with the product's data (`.agent-work/review-s22/fxdocs/`), the same document reads 1.06 by the judge and 1.11 bolted (0.99 rigid). A rib accepted by the judge at 0.95 to 1.0 can therefore read 1.0 to 1.06 bolted, while reading under 1 rigid. This is narrow and within the bolted–rigid bracket, so it is low.

### 5. Low (hand-off). The edited-fixture count is 15, not 16

The PR body and `blocked.md` items 3 and 7 say 16. Section (c) above has the case list.

## Also hunted, nothing found

- **Arches whose feet sit on a support-carrying line near but not at the contact.** The new rule matches the contact to the lower line's supports within the frame tolerance (0.01 m). An end beyond that is a roller, which only raises the reading, so the change cannot open an acceptance there. I built no case that sits within 0.01 m of a support without being held there. No product-built design in any runset log has an end read as `lower line` at a support, so rule 2's pinned branch is exercised only by fs-judge35's hand-written fixture.
- **Vault ribs held by a ring.** The revolve domes (hdome, hdome50, a 180-degree hrev180b) read their rafters as arches with one end on a lower ring away from its supports, now a roller. They are accepted at 0.9977 to 0.9989 with judge rows of 0.41 to 0.66, and fe3d rigid reads 0.01 to 0.03.
- **Torus.** htor50 and htor-big (SHS50, and a [6, 2.5] ring on CHS88.9) are refused (0.685, 0.672) on ring beam rows of 3.68 and 5.71.
- **Other cages on SHS50.** The Roof recipe on SHS50 (hroof50) is accepted at 0.98 with beam rows at 0.83 and fe3d 0.22 bolted.

## Could not verify

- **check-run.** I started `judge/check-run.mjs --suite design` on hv10L5. It runs the selftest before scoring, which the brief excludes, and it reached 2.4 GB in 4 minutes beside two other check-runs, so I stopped it by pid. No `judge/.scratch` file was left, and the tree is clean apart from this report. Verdicts here are the product's `design_score` reply and the judge's `scoreDesign` in process, which is what check-run scores (fs-judge35's PR says the same).
- **fe3d on torus and revolve.** In bolted mode fe3d reports zero-length chords (`Infinity`) on torus rings, and a mechanism (4,999 mm) on hrev180b. For these I used only the rigid figure or the judge's own rows, so the torus and revolve lines above are not a bolted reference.
- **The known-good fixture under fixture data.** fe3d reads the product's data, so finding 4's figure for `good-fj35-vault-rib-just-within-limit` is for the document rebuilt with product loads, not the selftest's fixture loads.
- **The cause of finding 3.** I did not profile the hung `frame_set`. Other builders' checks ran beside it, but an 8-minute call is far past any load effect.
- **A built fix.** Neither fix for finding 1 nor the fix for finding 2 was prototyped in a judge copy and swept; `ip3.mjs` only shows the merge on dumped inputs.
