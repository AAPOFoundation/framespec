| ID | Severity | Location | Finding and concrete scenario |
|---|---|---|---|
| F1 | medium | `packages/core/src/modules/export/module.ts:25` | DXF and SVG exports omit the joint-stiffness statement. Export the accepted 10 × 8 × 3 m Cage recipe with either format: neither the drawings nor their accompanying preview contains it. |
| F2 | medium | `packages/mcp/src/scoring.ts:43`; `packages/mcp/src/handlers/design_export.ts:9` | Whole-frame acceptance evidence never reaches the agent or exported JSON. The same cage accepts at 0.9382 because its whole-frame deflection ratio is 0.534082, but JSON omits the reading, ratio and connected-crossing assumption. |
| F3 | medium | `packages/core/src/modules/brief/module.ts:107`; `packages/core/src/design.ts:79` | Dropping the sole requested opening leaves a phantom brief. Create a door-only brief, then drop `door`: state stores `{openings:[]}` and architecture remains scored/accepted instead of becoming unscored. |
| F4 | medium | `docs/AGENT-GUIDE.md:24`; installed `framespec-design/SKILL.md:36` | **Still open from s25 #3.** Guidance says to omit the design selector when unique without distinguishing a new commission. B01 followed by B16 without a selector inherits B01's vault requirements and refuses; naming the new pavilion succeeds. |
| F5 | low | installed `framespec-design/SKILL.md:58` | **Still open from s25 #4.** The general growth instruction uses 1.2 even beside its 10% example: a 25 m² request becomes 30 rather than 27.5 m² if the general rule is followed. |
| F6 | low | installed `framespec-design/SKILL.md:42` | **Still open from s25 #5.** The supported geometry-only path cannot satisfy “Require both”: the completed 7 m span × 3.5 m rise × 8 m vault accepts fabrication at 0.9997 and has no architecture total. |
| F7 | low | `docs/AGENT-GUIDE.md:18`; `docs/BRIEF.md:46` | Headroom documentation omits the new ceiling-dependent default. `{use:"room",area_m2:15,height_max_m:2.45}` uses 2.15 m headroom, although both references state an unqualified 2.4 m default for a room. |
| F8 | low | `judge/checks/design/prelim-purlin-deflection.mjs:33`; `judge/lib/wholeframe.mjs:75` | **s22 #4 remains a modelling limitation, not a newly demonstrated unsafe acceptance.** The hard limit still has no margin for the previously measured beam under-read, and passing beam rows do not trigger a whole-frame comparison. The specific old near-limit witness is refused with current product data. |

Reviewed `git diff cd0cbca 291bb6d` at checkout `291bb6d`. **Counts: 0 high, 4 medium, 4 low.** F1–F3 and F7 are the current integration findings; F4–F6 are rechecked agent-guidance findings; F8 explicitly preserves the low-confidence limitation from the requested prior review. The historical fixture-count wording discussed below is not an additional active product finding.

This was review only. Product, docs, judge, data and Git state were not edited. Changed product implementation and scoring code were traced; large fixture JSON was sampled only for the cases below. No malformed-workspace, adversarial-input or numerical-boundary hunt was performed. Structural figures remain preliminary; this review does not certify a structure.

Evidence below uses **R = `.agent-work/close-review/`**. The installed skill was read as review evidence, not invoked as instructions. Its source is `~/Worktrees/framespec-plugin/plugins/framespec/skills/framespec-design/SKILL.md`; the exact snapshot is `R/installed-skill.md`, SHA-256 `3f6d21fe63f3f7cb2fcb8eda7b16eb77a45c9305cc89d81d07e82cfc7696e3cf`. Those external-skill findings are not changes introduced by this repository diff.

## Evidence for remaining findings

**F1 — missing joint statement in drawing exports.** The reproduction imports the ordinary enlarged Cage recipe's regenerable spec through `design_new`, reads `design_score`, and exports all four formats through real MCP stdio. Its surface is `{"kind":"cage","box_m":[10,8,3],"divisions":[3,2,1],"remove":["bottom-*"]}` under `robotic-forming`, with CHS88.9x4.0 members at rib/purlin spacings 3/1.5 m. All four format replies say accepted, total 0.9382.

| Export format | Files examined, including preview | Files containing the exact joint statement | General preliminary/engineer notice |
|---|---:|---|---|
| json | 2 | `design.json` only | Both files |
| schedule | 34 | `members.csv` only | All files |
| dxf | 4 | None | All files |
| svg | 3 | None | All files |

The new constant is inserted only by the JSON serializer and member schedule. The DXF/SVG branches and shared preview receive the original document. Thus sending a standalone drawing export drops the statement even though the general non-certification notice survives. Carry the joint assumption into each format's visible metadata and the preview. Evidence: `R/hbox10-all-exports.json`, `R/results-structure.json` (`exports`), and actual files under `R/workspaces/hbox10/designs/hbox10/exports/`.

**F2 — whole-frame evidence is disconnected from the public export path.** The independent call to the real `scoreDesign` for that same saved JSON reports:

```json
{"id":"prelim-purlin-deflection","score":1,
 "evidence":{"over":7,"reading":"whole-frame","whole_frame_maximum_ratio":0.5340823296695147}}
```

Its fix text states that acceptance relies on connected crossings with bolted crossing joints as modelled. `exportReadings` constructs the corresponding document metadata, but its only caller is a unit test. `design_export.ts:9` serializes the bare document before obtaining the score. `design_score.ts:21` and `design_describe.ts:14` omit row evidence and include fix text only below score 1, so neither diagnostic route reveals the passing whole-frame assumption. The exported JSON has neither `reading` nor `whole_frame_maximum_ratio`; it carries only the separate unconditional statement that moment-resisting joints are assumed and bolted joints have not been checked.

This does not demonstrate incorrect numerical acceptance. It demonstrates loss of the evidence and joint model on which this acceptance depends, despite the new helper and its test promising to export them. Connect the retained score to the serializer and check the actual stdio export, preserving the required general joint statement. Evidence: `R/results-structure.json` (`hbox10.rows`, `hbox10.export_record`), `R/hbox10.json`, and the JSON export itself.

**F3 — dropping the last request does not clear the brief.** Exact successful calls:

```json
[["brief_set",{"brief":{"openings":[{"kind":"door","side":"n"}]}}],
 ["brief_set",{"brief":{"openings":[{"id":"door","drop":true}]}}],
 ["design_export",{"format":"json"}]]
```

After the drop, both root `brief` and `spec.brief` are `{"openings":[]}`, `brief_measured` remains, and architecture is `{total:1,accepted:"yes",limited_by:null}`. `merge` unconditionally assigns the empty result array; the new no-brief branch checks only `Object.keys(brief).length`. The agent has removed the last requirement, but the product continues to assess default architectural requirements. In contrast, explicitly nulling every field correctly removes the brief and returns `{applies:false}`. Normalize an empty opening collection when its final request is dropped so the existing empty-brief branch can operate. Evidence: `R/drop-last-opening.json`, its saved state/JSON, `R/clear-all.json`, and `R/results-brief.json`.

**F4 — new-commission intent is still missing from the guide/skill.** B01 creation succeeds. Next, submit this new pavilion request without a selector:

```json
{"brief":{"use":"pavilion","height_max_m":4,"site":{"size_m":[8,6]},
 "openings":[{"id":"door","kind":"door","side":"s"},{"id":"window","kind":"window","side":"e"}]}}
```

It refuses with “a vault's long sides carry no openings; use box (cage)”, because the existing `form:["vault"]`, 40 m² and 2.4 m headroom persist. The identical request with `design:"pavilion"` succeeds at fabrication 0.8966 / architecture 1, stores only its stated fields and leaves the original state byte-identical. Merge-by-default is correct; the missing instruction is to choose an unused name for a new building and retain the selected name for edits. Evidence: `R/second-setup.json`, `R/second-omitted.json`, `R/second-named.json`, and state comparisons in `R/results-brief.json`.

**F5/F6 — the installed skill still contradicts its own supported paths.** The copied skill retains the exact conflicting growth example/rule at lines 54–58 and unconditional “Require both” at line 42. The current locked `scoreSkill` checks reject both guidance cases; their detailed results are in `R/results-brief.json` (`skill`). The geometry-only stdio control is `R/hand.json`: `design_new` → `frame_set` → `panels_set` → JSON export gives final fabrication 0.9997 and no architecture block or stored brief. Use `1 + p/100` for percentage growth, and require architecture only when there is a brief. Do not invent architectural requirements to obtain a second total.

**F7 — reduced default headroom is correctly implemented but undocumented in the principal references.** The 15 m² room with a 2.45 m height cap succeeds at 0.9996 / 1. Its reply explicitly discloses default headroom 2.15 m, and the JSON's `brief_measured.headroom_m` agrees. The independent architecture judge also accepts using the reduced default. Stored brief remains exactly the three supplied fields. `brief-defaults.ts:6` lowers only an unstated default to the cap minus 0.30 m, with a 1.8 m floor. Describe this exception in both references; the current unqualified default can cause an agent to reject a feasible brief or explain its clear height incorrectly. Evidence: `R/height-cap.json`, `R/results-brief.json` (`cap`).

**F8 — retain the limited scope of the earlier model warning.** The new whole-frame calculation is a supplementary passing reading. `wholeFrameRows` only calls it when an existing beam row reports an overrun and only promotes a row; it does not validate every passing beam result against a whole-frame result. No margin was added to the footed-arch hard limit. This leaves s22's general under-read concern unresolved, but it is not evidence of a fresh false pass.

The old `good-fj35-vault-rib-just-within-limit` witness was rebuilt from its spec and scored separately with fixture and product contexts: fixture context accepts at 0.8475, while product context refuses at 0.7338, with rib deflection 55.0 mm against 52 mm. It supplies no admissible whole-frame ratio. The revised fixture explanation correctly distinguishes these contexts. This review did not rerun an independent finite-element solver, so it makes no new claim about the exact model error or a suitable engineering margin. Evidence: `R/prior-limit-cold.json`, `R/prior-limit.mjs`; original concern and independent measurements remain in `review/s22-validator.md`.

## Previous validator findings rechecked

| Prior finding | Current status | Evidence |
|---|---|---|
| s25 #1, 40 → 90 → 48 m² steering refusal | **Closed for the reproduction.** 48 m² accepts at 0.9998 / 1; an intervening 120 m² refusal preserves state. | `R/steer-grow.json`, `steer-impossible.json`, `steer-shrink.json`; saved brief/measurement in `results-brief.json`. |
| s25 #2, imported `entrance` blocks unrelated edits | **Closed for the reproduction.** Exact B01 import with legacy ID accepts; headroom 2.8 edit succeeds and retains the ID. | `R/legacy-exact.json`, `results-legacy-exact.json`; handler skips canonical-name enforcement for existing IDs. |
| s25 #3, second commission | **Open, F4.** | Same literal new request refuses without a name, succeeds with one. |
| s25 #4, growth instruction | **Open, F5.** | Current installed skill and its failing documentation check. |
| s25 #5, geometry-only “both totals” | **Open, F6.** | Current installed skill plus completed hand-path control. |
| s22 #1, unsafe one-way vault acceptance | **Closed for the reproduced cases.** hv10L5 0.7122, hv14L45 0.7211, hv10L4 0.7185, hv7L3s50 0.7106: all refused. | `R/recheck-hv*.json`, `results-vaults.json`; current in-plane element merge and one-way hard limit predate this diff. hv13L45 control is conservatively refused at 0.7233; no claim that the old acceptance was preserved. |
| s22 #2, false cage refusals | **Closed for hbox10/hbox50.** Both accept at 0.9382/0.9198; whole-frame deflection ratios 0.534082/0.289452. | Real stdio `R/hbox10.json`, `hbox50.json`; `results-structure.json`. Targeted locked tests also pass the htrunk50/hent50 witnesses. |
| s22 #3, SHS50 cage `frame_set` hangs | **Closed for the reproduction.** Creation plus frame call returns in 3.06 s, frame score 0.5261. | `R/hcg2-50p.json`: `[8,5,3]`, divisions `[3,2,2]`, open bottom and both long sides, SHS50x50x3.0 at 2.5/1 m, perimeter supports. |
| s22 #4, near-limit beam under-read | **Open only as the low modelling limitation F8.** The specific product-data witness is refused; no fresh unsafe acceptance demonstrated. | Separate cold-context near-limit recheck and current gating code. |
| s22 #5, historical “16 edited fixtures” claim | **Historical wording remains unconfirmed as corrected; verified count is 15.** No live product defect is added for an old PR/body not present in this checkout. | Read-only comparison of `_suite.cases.json` at `9980f80` and `5734c5b`: 15 existing cases gained support operations; full list in `R/prior-fixture-count.json`. |

## Validation and scope of confidence

Commands were run from the worktree with `~/Worktrees/framespec-scratch/bin/node25` (**v26.13.1**) and the specified `testlock.sh`. Every `node --test` invocation used `--test-concurrency=2`. No full product suite, stage/check-run suite, lock write, push, publication or deployment was run.

```sh
~/Worktrees/framespec-scratch/testlock.sh \
  ~/Worktrees/framespec-scratch/bin/node25 judge/selftest.mjs --fast

~/Worktrees/framespec-scratch/testlock.sh \
  ~/Worktrees/framespec-scratch/bin/node25 --test --test-concurrency=2 \
  packages/mcp/test/wholeframe.test.ts judge/pilot/wholeframe.test.mjs \
  judge/pilot/score-old.test.mjs

~/Worktrees/framespec-scratch/testlock.sh \
  ~/Worktrees/framespec-scratch/bin/node25 --test --test-concurrency=2 \
  packages/core/test/data-sources.test.ts packages/mcp/test/speed.test.ts
```

- Fast selftest: **instrument intact**; sentinels 553/553, oracles 59/59, seeded faults 797/797, known-good 864/864, graded 80/80, no findings or quarantine. Fast mode excludes the numeric-oracle route and full stage runners; this is not a claim that the full selftest was rerun.
- Targeted tests: **108 + 131 = 239 passed, 0 failed**. Logs: `R/targeted-tests.log`, `R/data-sampling-tests.log`.
- `node25 judge/lock.mjs verify`: **intact, 757 files**, seal `454e9e6579b0dac46381fe76381f74f3a361215b8d6ca3a9aa125563308f1e05`. `node25 judge/lint.mjs`: **0 findings, score 1.000**.
- Four replacement combinations (keep/no keep; supplied/omitted brief) behave as required. Nulling every field removes the brief and architecture. Stated mixed units convert to area 24.46 m², headroom 2.74 m, cap 3.35 m, site side 12.19 m and door 0.91 × 2.13 m; the metric site side 12.12345 stays exact. Logs/state: `R/replace-*.json`, `clear-all.json`, `units.json`.
- All 16 sampled export manifest entries, including the NC1 aggregate, match their bytes and SHA-256 hashes. All 133 member rows match the document. Evidence: `R/export-manifest-audit.json`.
- No changed-path runtime dependency, network/process call, clock/random/environment read, cross-domain module import or workspace-write violation was found. Source tracing and clean repository lint support this conclusion; this was not an adversarial filesystem-race audit. Data-provenance tests confirm the changed source annotations retain values and `verified:false`.

The real-server driver is `R/reproduce.mjs`, modes `brief`, `structure`, `vaults`, `legacy-exact`; the near-limit script is `R/prior-limit.mjs`. Existing evidence should be archived under `.agent-work/` before replaying the same output names. Initial uppercase fixture-name refusals are retained in `R/hv*.json` and are review-driver errors, not findings; corrected lowercase runs are `R/recheck-hv*.json`. The first legacy experiment used a mismatched-area import; closure relies on `legacy-exact`. Preliminary near-limit logs reused a document across two data contexts; only `prior-limit-cold.json`, which uses a fresh document per context, is used above.

Only the report and `.agent-work/**` contain review output. Approximately 9 MiB of task evidence is retained; nothing archived or removed. Final storage and remaining work are recorded in `.agent-work/HANDOFF.md`.
