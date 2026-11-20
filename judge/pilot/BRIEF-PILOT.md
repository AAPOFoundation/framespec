# Brief pilot run contract

Run `node judge/pilot/score-brief.mjs <run-folder> <task-id> [--json]` from the checkout. Exit 0 means accepted, 1 refused and 2 a setup fault. The command retains check-run's absolute instrument and lock conditions. Authorized judge edits require the orchestrator's later review/reseal; this package does not reseal.

Each run contains:

- `transcript.jsonl`: the existing stream-json shape read by `pilot/metrics.mjs`.
- `mcp.json` with one server's `args` containing `--workspace`, or a top-level `workspace` string. A relative workspace path resolves from the run folder. The configured command is never executed; the harness uses this checkout's MCP server.
- Optionally `run.json`: `{ "workspace": "workspace", "design": "design-1" }`. Design is needed only when the workspace contains multiple designs.
- The workspace, including `designs/<id>/state.json` and the successful transcript export's `design.json` at the reported relative path, matching its SHA-256.

The agent's final-answer file is not an input. The harness requests `design_export` with `format: json` in that workspace and verifies the returned file hash. Missing or refused exports fail. Harness exports have their own `pilot-<transcript-digest>` folder and are excluded from the agent's call count. Task-targeted scoring copies and check logs belong under `.agent-work/fs-judge40/`; no product code is imported.

The eight one-shot expected fields come verbatim from brief-contract section 8. Each task separately carries `targets`, which replace the exported brief only for scoring. The original product measurement record is retained, and both the stored workspace brief and exported brief must match expected fields. Existing defaults may be explicit, openings match by id, and form-word order is immaterial. Numeric equality uses `thresholds.brief.agreement` (relative area, absolute lengths); categorical fields match exactly. Extra constraints are differences, not permission to make a task easier.

Steering tasks are independent, each starting from accepted B01. Save its pre-sentence workspace and transcript under `before/` before applying the sentence. The outer transcript contains only calls for that sentence, including its export. All tool calls count, including discovery and refusals, using metrics.mjs; the maximum is two. B01 has no site, so B01-area explicitly adds a fixed 10 x 10 m site during setup. Its pre-sentence brief must contain that site.

The height target is the actual clear height at the centre of the skin's plan bounds, plus 0.4 m, within the existing brief length agreement. Changing only `headroom_m` cannot pass. The area target is 1.2 times pre-sentence measured usable floor, within the existing floor-area full-credit band; the task's absolute 48 m2 target and site also apply. A west door must newly pass the judge's west passage test, where the old skin did not; changing a label cannot pass.

Other-measure holds are explicit in the task file. Height steering holds usable area, footprint and plan extents. Door steering holds these plus height, headroom share and opening clearances; short/long plan extents permit turning the building. Area steering holds height, headroom share and opening clearances. Measures necessarily changed by the requested edit (roof/opening heights when raising the interior, footprint/plan extents when enlarging) are not held. A held nonzero measure has a strict 5% relative band; a zero measure uses the existing length agreement. Unasked categorical brief fields remain fixed.

`fixtures/pilot/capture.mjs [B01|B16|area30]` captures real stdio replies, state and JSON export unchanged, with hashes and product revision. Its transcript envelope is scripted, not a model run, and claims no tokens or timings. Prior captures must be moved to task trash before repeating. `cases.mjs` reads these immutable fixtures and applies documented faults in memory; it never repairs a product record. Pure steering-measure controls are synthetic and do not claim a fabrication verdict.

Current base limitation: literal B01 and B16 brief_set outputs fail the merged form/measurement honesty checks. An ordinary 8 m span, 3.5 m rise B01 vault edit meets both totals (0.9997 / 1); its weight-zero vault predicate is false because the current ridge test follows the longer plan axis. B16 remains 0.8966 / 0.42, with a ridge verdict disagreement and window-width disagreement. Its required known-good acceptance assertion remains a visible MISS. Product/row changes are outside this package's authority.

The new task file is outside the old lock-paths list. Its exact bytes are pinned by SHA-256 in `pilot/brief-score.mjs`, already covered by the code lock. Both task loading and selftest check this digest, so the orchestrator's ordinary reseal seals the tasks transitively. Neither LOCK.sha256 nor lock-paths.json is edited here.
