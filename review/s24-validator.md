# Review s24 — Framespec at 06bf7f4

**Score: 8 / 10.** The requested long-lived session has matching product/judge totals and no observed stale measurements. S23 findings **1, 4 and 6 are closed** on their reproductions. Finding **2 is only partly closed**: the literal B21 first call still exceeds 20 seconds in two fresh servers. Both wording checks pass. No high-severity finding was found in this narrow review.

Evidence is in `.agent-work/review-s24/` (**R/** below). This review used default Node **v25.9.0**, real JSON-RPC calls through `packages/mcp/src/server.ts`, and sequential server sessions. Only `review/` and `.agent-work/` were written; product, judge and data were not edited. No network, selftest, full suite or Git mutation was run.

## Findings, most serious first

### 1. Medium — B21 still exceeds the normal call budget; s23 finding 2 remains partly open

**Reachable reproduction:** “A 30 m2 studio with 2.4 m headroom and a raised roof lantern, door to the east, at most 4.5 m high.” Send the literal `brief_set` in `R/calls/B21.json`, then follow the accepted totals with `design_export` JSON. No artificial geometry or malformed input is involved.

| Fresh server | First `brief_set` | Following JSON export | Both calls |
|---|---:|---:|---:|
| B21 | 24.843 s | 17.394 s | 42.238 s |
| B21 repeat | 22.259 s | 22.333 s | 44.592 s |

Both first calls exceed the requested **20 s** ceiling; the repeated export also exceeds it. Both sessions return accepted designs, fabrication **0.8121**, architecture **1**. Independent native scoring matches. This is a latency failure, not incorrect acceptance or a score-cache mismatch.

Replay with a fresh workspace:

```sh
node .agent-work/review-s24/drive.mjs \
  .agent-work/review-s24/calls/B21.json \
  .agent-work/review-s24/repro/b21-new \
  .agent-work/review-s24/repro/b21-new-log.json 60000
```

**Fix direction:** retain the measurement/score reuse, but reduce the remaining mandatory B21 planning/build/scoring work and calibrate its deterministic work budget against complete stdio calls with margin below 20 s. `packages/mcp/src/handlers/brief_set.ts:17` still finishes planning before creating `briefBudget`; `packages/mcp/src/common.ts:105` estimates spent work and gates optional reservations. B21 already omits the optional `try` suggestion, so suppressing that reply alone will not resolve these observations. Include the accepted-design export path: `packages/mcp/src/handlers/design_export.ts:10` invokes teaching-enabled `score(doc)` before preview generation. These are investigation points, not a phase-profiled attribution of the entire delay. Pin the literal B21 first call and its immediate export through stdio.

Evidence: `R/logs/B21.json`, `R/logs/B21-repeat.json`, `R/cli/B21-2.json`, `R/cli/B21-repeat-2.json`.

**Other requested timings:** fresh B16 **14.703 s**, B17 **15.617 s**, B19 **13.966 s**, each below 20 s. B16 in the requested mixed session took **26.739 s**, then **17.452 s** on the repeated sequence. That variability prevents claiming every normal B16 session stays below the ceiling, but does not establish a reproducible cache-related slowdown. No other review scoring ran during the timed sessions. The sandbox denied `ps`, so unrelated host load could not be independently excluded. The numbers are observations on this host, not a cross-machine guarantee.

## Long-lived server and cache correctness

`R/calls/long-lived.json` runs the following in **one** server process: create B01; create B09 with `design: "b09"`; steer B01 with `brief: {"headroom_m": 2.8}`; create B16 with `design: "b16"`. It exports each checkpoint, then revisits B09 and taller B01 after B16. The repeated sequence also uses one process.

| Checkpoint | Product and native fabrication | Product and native architecture | Native exit |
|---|---:|---:|---:|
| B01 | 0.9997 | 1 | 0 |
| B09 | 0.9973 | 1 | 0 |
| B01, taller inside | 0.9991 | 1 | 0 |
| B16 | 0.8966 | 1 | 0 |
| B09 revisited after B16 | 0.9973 | 1 | 0 |
| Taller B01 revisited after B16 | 0.9991 | 1 | 0 |

Creation/edit replies and export replies match the independent totals and acceptance. B01's requested headroom changes **2.4 → 2.8 m**, measured height **3.5 → 3.9 m**; usable floor stays **40 m2** and plan dimensions stay unchanged. B09 and taller B01 export byte-identical documents before and after B16. All six exports in the repeated session are byte-identical to their corresponding first-session exports. No shared stale measurement or scorecard was observed.

Evidence: `R/logs/long-lived.json`, `R/logs/long-lived-repeat.json`, `R/evidence/long-lived-measures.json`, `R/evidence/long-lived-repeat.json`, `R/evidence/scores-long-lived.json`.

## S23 closure measurements

| S23 finding | Result measured here | Status |
|---|---|---|
| 1 — B19 default-stack judge failure | Native CLI exit 0, fabrication 0.9754, architecture 1; no error rows, no stack override | Closed |
| 2 — four slow first calls | B16/B17/B19 below 20 s in fresh servers; B21 24.843 and 22.259 s | Partly open |
| 4 — low-headroom false door and architecture mismatch | Product edit/export and judge architecture all 0.2308, all refused on architecture | Closed |
| 6 — enlarged-cage score payload | 2,465 UTF-8 text bytes, fabrication 0.714/refused | Closed |

For the preserved `headroom-low-keep` edit, the stored requirement remains **2.4 m**, geometry height is **2.2 m**, usable floor is **0**, and the north door has `pass: false`, width **0**, height **0**. The independent judge gives `brief-honest` **1** and `brief-openings` **0**. The changed total versus s23 reflects the corrected honest record. Native CLI exits 1 as expected for the failed architecture. Evidence: `R/logs/headroom-low-keep.json`, `R/cli/headroom-low-keep-3.json`.

For the enlarged 10 × 8 × 3 m cage, the compact score reply retains the measured limit and remedy: “E17-18 deflects 54 mm against 40 mm; trials failed; shorten span/deepen section”. The **2,465-byte** measure follows s23 and the pilot's text-payload definition; the complete JSON-RPC line is **2,858 bytes** excluding its newline. This closes the reply-size finding, not the separate historical structural false refusal. Evidence: `R/calls/hbox10.json`, `R/logs/hbox10.json`.

## Agent wording

A real `brief_set` request containing `form: ["barrel vault"]` and `openings: [{"kind":"door","side":"n"}]` succeeds. Stored state, exported brief and exported specification all contain **`form: ["vault"]`** and **`id: "door"`**. They exactly match the locked B01 target, and only one design exists. Product/native totals are **0.9997 / 1**, accepted. Evidence: `R/calls/wording.json`, `R/evidence/wording.json`, `R/cli/wording-2.json`.

## Native CLI method and limits

The design CLI calls selftest when its exact-key cache is absent; this review explicitly forbids selftest. I copied the current judge byte-for-byte into `R/cli-judge/` and reused an existing intact cache with the exact current judge/runtime key. The native CLI code was not modified. Each invocation uses `--root .` and the exported document's fabrication profile; omitting the profile would instead select conventional-2026 for robotic-forming documents.

For B19, the actual default-Node command is:

```sh
node .agent-work/review-s24/cli-judge/check-run.mjs --root . \
  --suite design \
  --input .agent-work/review-s24/ws/B19/designs/b19/exports/review/design.json \
  --profile robotic-forming --json
```

All **14 native comparisons** match both available product totals and acceptance, with intact lock/cached selftest, no error rows, no absolute faults and no quarantines. The selftest cache's bytes and modification time did not change. Six additional repeated-session exports are byte-identical to already judged documents. All **20 exports** match their advertised byte counts and SHA-256 values. Evidence: `R/evidence/cli-cache-provenance.json`, `R/evidence/cli-cache-after.json`, `R/evidence/score-summary.json`, `R/evidence/session-summary.json`.

This narrow review does not revalidate s23 findings 3 or 5, structural FE controls, fabrication packs, all 24 briefs, rare inputs, or a live Claude session. It measures real MCP calls with fixed plausible arguments, not model tokens or model decision time. No fresh selftest or full suite was run. No fix was implemented. Structural results remain preliminary and require licensed-engineer verification before fabrication.

## Handoff

All **40 MCP calls** completed without transport/tool errors; all **10 server processes** recorded shutdown, and every native CLI process exited. The original judge/data lock remains intact at **578 files**. The report, raw evidence, exports, scripts and exact judge/cache copy are retained. Nothing was archived, deleted or removed. Final storage, scope and process evidence is recorded in `.agent-work/HANDOFF.md` and `R/evidence/final-audit.json`.
