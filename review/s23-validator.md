# Review s23 — Framespec at bedf6e9

**Score: 7 / 10.** The eight selected contract briefs build and export accepted, all three B01 steering sentences work in one edit, and the three fabricator packs pass their read-back checks. The seeded wrong designs are refused against the original requirements. The unsafe landed-vault reproductions from s22 are closed. Ordinary cage briefs still exceed the call budget, B19 breaks the judge's default-stack architecture measurement, and the acknowledged cage false refusal remains.

This is an independent, read-only product/judge review on Node 25.9.0. Evidence is under `.agent-work/review-s23/` (abbreviated **R/** below). No product, judge, data, Git history or configuration was changed. No network, full product suite or selftest was run. A review harness briefly landed at the repository root through a path typo; it was moved into R/ before execution. Final retained changes are the authorised report and scratch artifacts.

## Method and native CLI verification

All product sessions use JSON-RPC over the real `packages/mcp/src/server.ts` stdio transport. `R/drive.mjs` records complete arguments/replies, UTF-8 text bytes, elapsed request/response time and server shutdown. It stops its child even after a timeout. Call lists are in `R/calls/`; full replies are in `R/logs/`.

The requested CLI normally invokes selftest when its cache is absent, conflicting with this review's explicit prohibition. The checkout had no cache. I first used `scoreDesign` and `scoreArchitecture` directly, then found an existing cache with the **exact current judge/runtime key**. I copied the current judge byte-for-byte to `R/cli-judge/` and the matching cache unchanged into its `.scratch/`. Unmodified `check-run.mjs`, with `--root .`, then ran all eight baselines, five seeds, the independently targeted easier-brief seed, three steering exports and both B19 stack settings. Every native report has an intact lock, cached intact selftest, no quarantined checks and no absolute fault. The cache timestamp stayed unchanged. Thus the native CLI gap recorded earlier in progress is **closed**, without executing selftest. Provenance: `R/evidence/cli-cache-provenance.json`; results: `R/cli/` and `R/evidence/cli-summary.json`.

The CLI uses each document's fabrication profile explicitly; its omitted-profile default is conventional-2026 even for robotic-forming documents. Example, on the preserved B19 export:

```sh
node .agent-work/review-s23/cli-judge/check-run.mjs --root . --suite design --input .agent-work/review-s23/ws/B19/designs/b19/exports/review/design.json --profile robotic-forming --json
```

To replay a finding from calls, substitute its case name below for CASE and use a fresh workspace:

```sh
node .agent-work/review-s23/drive.mjs .agent-work/review-s23/calls/CASE.json .agent-work/review-s23/repro/CASE .agent-work/review-s23/repro/CASE-log.json 60000
```

## Findings, most serious first

### 1. Medium — B19 cannot be judged correctly with default Node options

**Reachable reproduction:** the literal B19 sentence, “A tall box-form gallery of 16 m2 with 3 m headroom, a door to the west and a skylight.” Replay `R/calls/B19.json`, then score its export with the native command above. No geometry was hand-corrupted.

Product creation/export report fabrication **0.9754**, architecture **1**, both accepted. The default-stack CLI exits **1**, architecture **0**: all five weighted architecture rows have status `error`, with `Maximum call stack size exceeded`. Adding `--stack-size=4096` before the script makes the same document exit **0**, architecture **1**; fabrication stays 0.9754. The exception is caught by the row runner, so this is a failed measurement/false refusal, not an uncaught server-process crash.

**Cause:** `judge/lib/brief.mjs:326`, `skyFrame`, spreads polygon extrema into `Math.min` and `Math.max`. This ordinary design produces 317,952 mesh triangles, 164,394 reaching the headroom plane. Direct measurement gives a RangeError at that line. The existing selftest's intact result does not cover this actual B19 failure.

**Proposed fix:** accumulate both east and north extrema in the existing loop, avoiding argument spreads proportional to mesh size. Add the literal B19 exported design as a default-Node regression, without a stack-size override. Evidence: `R/cli/B19-default-stack.json`, `R/cli/B19-stack4096.json`, `R/evidence/B19-stack-error.json`.

### 2. Medium — Four literal brief calls exceed the 20-second ceiling

**Reproduction:** replay `R/calls/B16.json`, `B17.json`, `B19.json` or `B21.json`, one fresh server at a time. All four eventually return accepted designs; the problem is on the normal first call.

| Brief | `brief_set` seconds | Result |
|---|---:|---|
| B16, pavilion with south door/east window | 36.821 | Accepted |
| B17, box office with two windows | 20.328 | Accepted; initial run was 20.283 s |
| B19, box gallery with skylight | 24.226 | Product accepts; judge issue in finding 1 |
| B21, studio with roof lantern | 54.737 | Accepted |

B16 and B21 initially hit the review's 25-second watchdog. Separate 60-second allowance replays produced the completed times above. There was no concurrent review scoring during those replays. This is reproducible whole-call work, not a rare malformed input.

A read-only B16 phase diagnostic took 34.577 s: planning/measurement 9.126, building and measuring the document 6.367, scoring/teaching levers 10.954, and suggestion trials 8.130. The guard in `packages/mcp/src/common.ts` estimates cage scoring, while `handlers/brief_set.ts` performs planning before it and suggestion trials afterwards. B21's later `design_score` refuses its estimated two-profile cost of 21.1 s, even though creation already spent nearly 55 s.

**Proposed fix:** budget the entire brief pipeline with deterministic work counts, including geometry measurement and every candidate score. Reuse the measured candidate where identity permits; share or avoid duplicate teaching/suggestion searches. Stop optional improvement searches before their budget is consumed. Pin these literal briefs through stdio. Evidence: `R/logs/B16-long.json`, `B17-timing.json`, `B19.json`, `B21-long.json`, and `R/evidence/B16-phases.json`.

### 3. Medium — The acknowledged s22 enlarged-cage false refusal remains open

**Reproduction:** `R/calls/hbox10.json`, the documented Cage recipe enlarged to 10 × 8 × 3 m, with its CHS88.9 frame. Current fabrication total is **0.714**, refused on preliminary deflection. The judge's E17-18 reads **53.9 / 40 mm**, ratio 1.35. Re-running s22's independent whole-frame FE harness with bolted crossings gives a worst frame ratio **0.52**; its cited problematic head is part of a two-way supported roof grid.

The footed-arch hard limit still treats the head in isolation and misses the stiffness of the crossing grid. This is the previously acknowledged medium, not a regression attributed to fs-judge36.

**Proposed fix:** distinguish a two-way grid of supported portals from a one-way vault before applying the isolated footed-arch hard limit. Keep the landed vault failures in the same regression set so the exemption cannot reopen s22's unsafe cases. Evidence: `R/scores/hbox10.json`, `R/evidence/hbox10-fe3d.txt`. The FE model is a preliminary cross-check, not engineering certification.

### 4. Low — A normal hand edit produces a false door record and mismatched architecture totals

**Reproduction:** `R/calls/headroom-low-keep.json`: create B01, then `design_new` with `replace:true`, `keep:true`, an extruded arch of span 7 m, rise 2.2 m and the original length. The stored 2.4 m headroom requirement remains.

Usable floor is zero. Nevertheless the product records the north door as passing, width 1.751 m and height 2.174 m. Product architecture is **0.3692**; the judge gives **0.0923**, correctly failing both passage and honesty as well as area/headroom. The passage must reach usable floor, which does not exist. **Both scorers reject the building**, so this seed is not an unsafe overall acceptance.

**Cause/fix:** `packages/core/src/modules/massing/swept.ts:64` tests the opening's cross-section without requiring usable floor at the brief's headroom. Apply that condition to the swept opening result and test the preserved `keep:true` path against the judge. Evidence: `R/logs/headroom-low-keep.json`, `R/scores/headroom-low-keep.json`; the equivalent seeded spec is also refused by `R/cli/headroom-low.json`.

### 5. Low — fs-judge36 refuses the existing near-limit 13 m vault control

**Reproduction:** `R/calls/hv13L45.json`: 13 m semicircular vault, length/rib spacing 4.5 m, SHS100x100x5.0. It is now refused at **0.7233** with two `one_way_over` ribs. Judge deflection is **52.3 / 52 mm**; the independent FE rerun gives **51.3 / 52 mm**, ratio 0.99. The README already discloses this consequence under product data.

This is a narrow conservative discrepancy near the limit, far less serious than the former under-read. **Proposed fix:** reconcile the landed-load/discretisation reading against a converged reference and pin the control under product data alongside hv14L45. Do not widen a global acceptance margin to hide the discrepancy. Evidence: `R/scores/hv13L45.json`, `R/evidence/hv13L45-fe3d.txt`.

### 6. Low — The enlarged-cage score reply still exceeds 2.5 KB

**Reproduction:** the `design_score` call in `R/calls/hbox10.json` returns **2,760 UTF-8 text bytes**, without paging. Its long unsuccessful lever explanation survives the compact reply formatter.

**Proposed fix:** compact that teaching-fix branch in `packages/mcp/src/reply.ts` and move extended diagnostics to the existing detail page while retaining the measured limit and remedy. Pin the enlarged Cage recipe in the reply-budget sample. Evidence: `R/logs/hbox10.json`, row 4. The selected brief-path replies themselves meet the size ceiling.

## Checks that passed

### fs-judge36 and independent controls

| Reachable vault | Current total | Judge worst deflection | Result |
|---|---:|---:|---|
| hv10L5 | 0.7122 | 52.0 / 40 mm | Refused; independent FE ratio 1.34 |
| hv14L45 | 0.7211 | 70.0 / 56 mm | Refused; independent FE ratio 1.16 |
| hv10L4 | 0.7185 | 42.4 / 40 mm | Refused |
| hv7L3s50 | 0.7106 | 30.6 / 28 mm | Refused |

All four report two `one_way_over` ribs. The 1 mm merge's numerical control gives exactly the same 59.89933594 mm deflection for a clean sampled arch and the same path with a 0.004 mm split at a loaded node; both reduce to 201 nodes. B01 supplies an accepted ordinary vault control. No remaining unsafe acceptance was found on these paths. Evidence: `R/evidence/merge-check.json`, `R/scores/hv*.json`.

### Eight literal briefs and five wrong-design seeds

| Brief | Product and native CLI fabrication | Product and CLI architecture | CLI exit |
|---|---:|---:|---:|
| B01 | 0.9997 | 1 | 0 |
| B02 | 0.9996 | 1 | 0 |
| B06 | 0.9991 | 1 | 0 |
| B09 | 0.9973 | 1 | 0 |
| B14 | 0.9472 | 1 | 0 |
| B16 | 0.8966 | 1 | 0 |
| B17 | 0.9715 | 1 | 0 |
| B21 | 0.8121 | 1 | 0 |

Each stored brief matches the independently retained locked task fields. B01's usable area also agrees with the independent expression `2 sqrt(3.5² − 2.4²) × 7.8506867198 = 40 m2`; door dimensions agree with its semicircle.

Wrong north-door orientation, 10% short usable floor, low headroom and height 0.3 m over the cap all exit **1**, architecture respectively **0.4615, 0.4615, 0.0923, 0.5077**. The easier stored 30 m2 brief passes when judged against itself, as expected. Substituting the original B01 target without repairing its record makes the CLI exit **1**, architecture **0.4615**; the pilot comparison additionally rejects `brief.area_m2`. No seeded wrong design passes against the original sentence target. Details: `R/evidence/brief-summary.json`, `stored-brief-comparison.json`, `B01-analytic.json`, `R/cli/`.

### Steering

Three independent accepted B01 baselines; the area case adds the plan's 10 × 10 m site. One `brief_set` edit per sentence:

- Taller: centre clear height **3.5 → 3.9 m**, requested headroom **2.4 → 2.8 m**; held area and plan measures unchanged.
- Door west: west passage changes from false to true; all specified held measures unchanged.
- 20% larger: usable area **39.9993 → 47.9992 m2**, site overrun zero; held height, headroom share and opening clearances unchanged to floating-point noise.

The locked pilot's held measures all satisfy 5%; all three native CLI runs exit 0 and match both reply totals. Edit calls take 0.301–0.402 s and 642–677 bytes. Evidence: `R/evidence/steering-summary.json`, `R/scores/B01-{height,door,area}.json`.

### Fabricator packs

The focused native `judge/checks/export/pack/suite.mjs --suite export` CLI gives **8/8 rows on each of B01, B09 and B17**. The independent Python reader in `R/spotcheck.py` imports no product or judge parser. Representative checks:

| Pack | Part / computed cut length | Closed blank extents | Bending station error | NC1 |
|---|---|---|---:|---|
| B01 | rib-1-1 / 5497.787144 mm | P1: 1089.557 × 2606.896 mm | 0.0508 mm | M1, SHS100, C350L0, qty 8, 5497.787 mm |
| B09 | rafter-1-1 / 5865.277868 mm | P1: 1157.124 × 382.849 mm | 0.2273 mm | M1, SHS75, C350L0, qty 21, 5865.278 mm |
| B17 | E0-1 / 927.530953 mm | P27: 649.976 × 484.982 mm | 0.00081 mm | M1, CHS88.9, C350L0, qty 2, 927.531 mm |

Manifest local geometry and placement reconstruct the chosen design members to below 0.001 mm at their recorded points. Every checked DXF vertex equals its manifest cut outline, and extents agree with design-developed dimensions. Four controls are refused: a missing part, NC1 length +2 mm, bending offset +2 mm, and an open DXF outline. Evidence: `R/scores/B*-pack.json`, `R/evidence/pack-spotchecks.json`, `pack-controls.json`.

### Speed/size totals and the cache assumption

The canonical 50-call sample covers eight brief/export sessions, their score/describe calls, three pack export pairs and the three steering sessions. Median time **0.309 s**, p95 **20.328 s**, max **54.737 s**. Reply median **839.5 bytes**, max **2,462 bytes**. Sizes follow the judge pilot's UTF-8 text-payload definition. Retries and B19 are separately retained; across the full review there are 99 tool-call attempts. Initial watchdog interruptions are censored observations, not successful 25-second responses. Evidence: `R/evidence/metrics.json`.

The member-clearance normal cache is keyed by surface identity, but the agent path satisfies that assumption: `buildDoc` recursively freezes the surface and vertices, attempted in-place mutation throws TypeError, repeated inputs reuse a frozen document, and replacement creates a new frozen surface without changing the old one. **Closed as an agent-path concern**; mutable direct judge callers were not represented as a reachable product failure. Evidence: `R/evidence/cache-path.json`.

## Judge gaps and limits of this review

- Native design scoring alone trusts the stored brief. The locked pilot's external target and stored-field comparison are necessary; they catch the 30-versus-40 m2 seed.
- Pack full credit is read-back consistency, not a completely resolved fabrication pack. B17 has **244/280 double-curved panels with unresolved forming/flat blanks**; only 36 have DXF blanks. The blank row intentionally excludes double panels. A completion gate should report unresolved part counts separately rather than treating 8/8 as complete cutting/forming instructions.
- The DXF row checks closure, quantities, marks and area, rather than complete outline-shape equality. The independent vertex checks here cover three representative blanks, not every outline. No actual wrong outline was found.
- Form rows retain weight zero pending calibration; architecture acceptance is not a calibrated taste verdict. Headroom-to-skin and unasked openings retain the contract's stated leniencies.
- Nine of 24 literal briefs were built, not all 24. These are deterministic stdio replays, not live Claude pilot runs; model tokens and end-to-end model wall time were not measured.
- The prior exact-key selftest result was reused, never rerun. No full product suite, certification, physical fabrication, connection design or nonlinear structural analysis was performed. FE comparisons reuse the s22 harness in bolted mode and retain its stated approximations. No proposed fix was built or swept.

## Handoff and storage

All 38 stdio server sessions record shutdown; diagnostic and CLI processes exited. Original judge/data hash verification remains intact at 577 files. Evidence, exports, the exact judge/cache copy and review scripts are retained in one scratch tree, well below 10 GiB. Nothing was archived, deleted or removed. Final measured storage and the process/scope audit are in `.agent-work/HANDOFF.md` and `R/evidence/final-audit.json`.
