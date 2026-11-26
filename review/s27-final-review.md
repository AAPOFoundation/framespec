| ID | Severity | File:line | Finding and concrete failing input |
|---|---|---|---|
| R1 | medium | `framespec-plugins:plugins/framespec/skills/framespec-design/SKILL.md:35` | “Send site only for newly stated site dimensions” excludes valid orientation-only corrections and site clearing. After the standard B02 shed on a 5 × 8 m site with `long_axis:"ns"`, the user says “The plot's longer side actually runs east–west; keep everything else.” Following the dimensions-only rule omits `site` and exports the old 6.635 m north–south footprint, exceeding the corrected site's 5 m limit by 1.635 m. Sending only `site:{long_axis:"ew"}` succeeds and fits. |

Reviewed `git diff 291bb6d d9392a5` at HEAD `d9392a51b5643a36dce3fb68a1ef1a1aebe7f72d`, plus the specified w2n skill. **Counts: 0 high, 1 medium, 0 low.** All requested s26 closures—F1, F2, F3, F4's documentation portion and F7—are verified for their reproductions. No additional geometry, numerical-acceptance or exported-document regression was demonstrated in the reviewed change set.

This is review only. The external skill was read as the subject of review, not invoked as operating instructions. No product, documentation, plugin, judge, data or Git metadata was changed. Evidence below uses **R = `.agent-work/s27-review/`**. The skill snapshot is `R/w2n-SKILL.md`: 4,082 bytes, SHA-256 `73c37dcf864922e38f8fddaf45251757465ebd875cb50d1515ed44d219da8609`.

## R1 evidence: site changes need not restate dimensions

The new sentence contradicts the skill's field table at line 30 (`long_axis` if stated), its instruction at line 16 to send changed fields, and the same paragraph's “site by key” / “null clears” rules. The product and references agree: `docs/AGENT-GUIDE.md:15,44`, `docs/BRIEF.md:42,58,67`, and `packages/core/src/modules/brief/module.ts:84–88` allow a site orientation edit or clear without a dimensions edit. The merge starts from the stored site and applies only supplied keys; omitting `site` preserves the entire old site.

Reproduction uses the ordinary B02 commission, not a numerical boundary or malformed input:

```json
{"design":"site","brief":{"use":"shelter","area_m2":18,"headroom_m":2.1,"form":["vault"],"site":{"size_m":[5,8],"long_axis":"ns"},"openings":[{"id":"door","kind":"door","side":"s"}]}}
```

For the subsequent sentence “The plot's longer side actually runs east–west; keep everything else,” compare these `brief_set` calls:

```json
{"design":"site","brief":{}}
```

```json
{"design":"site","brief":{"site":{"long_axis":"ew"}}}
```

The first call models literal compliance with the new dimensions-only restriction: no dimensions were newly stated, so the orientation field is omitted. It is an instruction-induced error, not a claim that every agent will necessarily resolve the contradictory prose this way. The second call supplies the changed requirement that the field table and product support.

| Outcome | Site omitted | Orientation patch supplied |
|---|---:|---:|
| Stored `site.long_axis` | `ns` | `ew` |
| Built east–west × north–south plan, m | 5 × 6.635 | 4.95 × 5 |
| Product fabrication / architecture | 0.9996 / 1, both accepted | 0.9985 / 1, both accepted |
| Judge site overrun against the user's corrected site, m | 1.6348880269703736 | 0 |
| Judge architecture against the corrected requirement | 0.3692, refused | 1, accepted |
| Judge stored-brief comparison | Fails `brief.site.long_axis` | Passes |

The judge's `scoreDocument` substitutes the actual requested target using its existing `targetDocument` path; it does not repair the stored measurement. Thus the omitted-site result is accepted for the stale brief, but fails the corrected user requirement. Evidence: `R/site-calls.json`, immutable per-step exports under `R/workspaces/site/designs/site/exports/`, `R/results-site.json`, and `R/site-target-check.json`.

The same restriction also excludes the documented `{"site":{"long_axis":null}}` and `{"site":null}` operations when a user removes orientation or site constraints. Both were successfully replayed; neither requires new lengths. These are consequences of the same sentence, not additional findings.

Recommended correction: “Send site only for changed site requirements, including dimensions, orientation or explicit clearing; staying on an unchanged site needs no site field.” Keep the existing field-table rule for a first brief or new site.

## Requested prior findings rechecked

| s26 finding | Status | Command/output and code-path evidence |
|---|---|---|
| F1: joint statement missing from DXF, SVG and previews | **Closed.** | `reproduce.mjs closure` imports hbox10's regenerable spec and exports all four formats through MCP stdio. Exact joint text is present in both DXFs, `forming.csv`, both SVGs and every preview; the general preliminary/engineer notice survives. The two drawing writers and `preview.ts:67` include it. The 38 export tests include visible SVG text, DXF comments and preview-footer checks. |
| F2: whole-frame evidence missing from public JSON | **Closed.** | `design_export.ts:10–14` obtains the retained score before JSON serialization and calls `exportReadings`. hbox10 still accepts at 0.9382. JSON contains deflection reading `whole-frame`, ratio `0.5340823296695147`, and the connected-crossings/bolted-joint assumption, matching an independent `scoreDesign` call. Stored spec has no reading metadata. `R/results-closure.json`, `wholeframe`. |
| F3: last opening leaves a phantom brief | **Closed.** | `brief/module.ts:114–115` removes empty collections, activating the existing empty-brief path in `design.ts:76–82` and the geometry-preserving branch in `handlers/brief_set.ts:32–36`. Door-only creation → drop `door` → score/export removes root/spec/stored brief and `brief_measured`; architecture is unscored. Surface/frame/panels/profile compare equal. `R/drop-calls.json`, `R/results-closure.json`, `drop`; focused F3 and empty-normalization tests pass. |
| F4: docs do not distinguish new commissions | **Closed for the requested docs portion.** | `docs/AGENT-GUIDE.md:24` now explicitly requires a new unused name; the skill agrees at line 16. B01 as `studio`, followed by B16 as `pavilion`, succeeds at 0.9997 / 1 and 0.8966 / 1 respectively. The new brief contains only B16's fields, including its stated site; B01's state stays byte-identical. `R/commissions-calls.json`, `R/results-closure.json`, `commissions`; selector behavior is in `handlers/brief_set.ts:10–15`. |
| F7: capped default headroom undocumented | **Closed.** | Both `docs/AGENT-GUIDE.md:18` and `docs/BRIEF.md:48` now match `brief-defaults.ts:2–6`, including rounding, the 1.8 m floor, and preserving stated headroom. `{use:"room",area_m2:15,height_max_m:2.45}` replies with default 2.15 m and exports the same measurement without adding headroom to the stored brief. `R/headroom-calls.json`; targeted F7 docs test passes. |

For hbox10, the JSON and preview both contain the joint statement; schedule retains it in `members.csv` and its preview. Every non-NC1 file's returned bytes and SHA-256 were checked against disk, with no mismatch. The test covers each format as a delivered set; it does not claim that every individual schedule component carries the joint statement. `R/results-closure.json`, `exports` records exactly which files were checked.

The changed pilot reply fixture has exactly four scalar differences: the JSON and preview byte counts/hashes in reply id 16. Other reply fields remain identical. Evidence: `R/fixture-delta.json`, obtained by decoding the old fixture from `git show 291bb6d:packages/mcp/test/fixtures/slow-calls/pilot-before.ndjson` and comparing it to the current fixture. The changed recipe pins likewise leave document/spec hashes unchanged; the B21 document pins change for exported whole-frame metadata. No baseline replay of the full slow-call suite was run.

The README and AGENTS Node wording consistently says 25.9 or later, with gates on 26.13.1. All checks here used v26.13.1; older Node versions were not rerun.

## Skill controls and scope

- **First brief with a stated site:** a new 20 m² pavilion on a 12 × 8 m site stores those dimensions and accepts both totals.
- **Stay on the same site:** send only `area_m2:24` for 20% growth. The 12 × 8 m site persists, and both totals accept. The new sentence correctly discourages inventing or resending a site in this case.
- **Newly stated site dimensions:** steering with `site:{size_m:[14,10],long_axis:"ew"}` stores the new site and accepts. The sentence does permit these newly stated dimensions; no finding is made against that path.
- **New commission with a site:** the separately named B16 case above stores its own 8 × 6 m site without B01 inheritance.
- **Earlier growth and hand-total guidance:** the specified w2n skill passes the locked `scoreSkill` checks for `skill-growth` and `skill-hand-totals`. Its percentage formula and conditional architecture requirement are present. No prior installed-skill finding was carried forward merely because it appeared in s26.

Site controls are recorded in `R/same-and-new-site-calls.json` and `R/results-site.json`. The reviewed path is ordinary commission creation, steering and exporting. This review did not hunt malformed workspaces, adversarial filesystem cases or numeric limits, rerun a finite-element solver, or reopen s26's separately scoped modelling limitation F8. Structural figures remain preliminary.

## Commands and validation

Run from this worktree; `N = <scratch>/bin/node25` and `L = <scratch>/testlock.sh` below are notation, not environment values.

```sh
L N judge/selftest.mjs --fast
L N --test --test-concurrency=2 packages/core/test/export.test.ts packages/mcp/test/close-review.test.ts
L N --test --test-concurrency=2 --test-name-pattern='F3:|F7:|empty briefs normalize' packages/mcp/test/brief-defects.test.ts packages/mcp/test/docs.test.ts
L N .agent-work/s27-review/reproduce.mjs site
L N .agent-work/s27-review/reproduce.mjs closure
L N .agent-work/s27-review/site-target-check.mjs
N judge/lock.mjs verify
N judge/lint.mjs
```

- Fast selftest: **instrument intact**; sentinels 553/553, oracles 59/59, seeded faults 797/797, known-good 864/864, graded 80/80; no findings or quarantine. Fast mode omits the full numeric-oracle/stage routes.
- Targeted tests: **41 passed, 0 failed** (38 export tests and 3 brief/docs tests). Logs: `R/export-tests.log`, `R/brief-doc-tests.log`.
- Lock verification: **757 files intact**, seal `454e9e6579b0dac46381fe76381f74f3a361215b8d6ca3a9aa125563308f1e05`. Lint: **0 findings**, score 1.000.
- No full suite, lock write, Git write, remote access, push, publish or deploy was performed.

The first site-driver experiments used a refused 40 m²/site combination, initially parsed error text incorrectly, and reused the `latest` export destination. Those artifacts are retained separately in `R/initial-site-control/` and the `site-driver-parse-failure` paths, and are excluded from findings. The final B02 reproduction handles refusals and uses unique `step-N` export destinations. Existing evidence must be moved aside under `.agent-work/` before replaying the same driver names.

Approximately 12 MiB of review evidence is retained in one scratch tree. Final scope/storage checks and the severity count are recorded in `.agent-work/HANDOFF.md`.
