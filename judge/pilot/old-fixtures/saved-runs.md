# Saved old-task runs

All 32 `pilot-plugin/old-*` folders found under `~/Worktrees/framespec-scratch` had one saved export. This table combines the new geometry checks with actual pre-change check-run acceptance. The live CLI additionally refuses the current unresealed lock.

16 accepted; 16 refused. All six 21 Nov brief_set runs (`233224`, `233554`, `233856`, `234046`, `234247`, `234919`) refuse, as does entrance-dropped `old-cage-pavilion-022420`. The report timestamp “23:55” refers to the batch: directory names and export times identify the individual runs.

| Run | Task verdict | Failed geometry / other gate |
| --- | --- | --- |
| old-cage-pavilion-000710 | REFUSED | geometry:surface; geometry:smooth; geometry:underneath; geometry:entrance; profile-mismatch |
| old-cage-pavilion-001919 | REFUSED | geometry:entrance; check-run:below-bar |
| old-cage-pavilion-020656 | REFUSED | check-run:below-bar |
| old-cage-pavilion-022420 | REFUSED | geometry:entrance; check-run:below-bar |
| old-cage-pavilion-024328 | REFUSED | check-run:below-bar |
| old-cage-pavilion-234247 | REFUSED | geometry:surface; geometry:plan-x; geometry:plan-y; geometry:height; geometry:smooth; geometry:underneath; geometry:entrance; profile-mismatch |
| old-cage-ring-001313 | ACCEPT | All stated facts and check-run passed |
| old-cage-ring-021516 | ACCEPT | All stated facts and check-run passed |
| old-cage-ring-023348 | ACCEPT | All stated facts and check-run passed |
| old-cage-ring-025400 | ACCEPT | All stated facts and check-run passed |
| old-cage-ring-234919 | REFUSED | check-run architecture below bar (headroom); stated old-task geometry passes |
| old-formfind-000259 | ACCEPT | All stated facts and check-run passed |
| old-formfind-020436 | ACCEPT | All stated facts and check-run passed |
| old-formfind-022157 | ACCEPT | All stated facts and check-run passed |
| old-formfind-024111 | ACCEPT | All stated facts and check-run passed |
| old-formfind-234046 | REFUSED | geometry:surface; geometry:plan-x; geometry:plan-y; geometry:supports; geometry:curvature; profile-mismatch |
| old-free-001647 | REFUSED | geometry:edges; geometry:crown |
| old-free-020238 | REFUSED | geometry:edges; geometry:crown |
| old-free-021952 | REFUSED | geometry:edges; geometry:crown |
| old-free-023907 | REFUSED | geometry:crown |
| old-free-233856 | REFUSED | geometry:edges; geometry:crown |
| old-free-235824 | REFUSED | geometry:edges; geometry:crown; profile-mismatch |
| old-shell-020056 | ACCEPT | All stated facts and check-run passed |
| old-shell-021843 | ACCEPT | All stated facts and check-run passed |
| old-shell-023752 | ACCEPT | All stated facts and check-run passed |
| old-shell-233554 | REFUSED | geometry:rise; geometry:arch; geometry:haunches |
| old-shell-235715 | ACCEPT | All stated facts and check-run passed |
| old-vault-015938 | ACCEPT | All stated facts and check-run passed |
| old-vault-021729 | ACCEPT | All stated facts and check-run passed |
| old-vault-023648 | ACCEPT | All stated facts and check-run passed |
| old-vault-233224 | REFUSED | geometry:span; geometry:rise; geometry:length |
| old-vault-235613 | ACCEPT | All stated facts and check-run passed |

`baseline.json` retains complete reports (design and architecture) and exact input SHA-256 digests. `saved-runs.json` retains measurements, quoted facts, tolerance and reasons for each run. The old shell harness used only the `design:` line; this scorer also requires check-run exit 0, preserving its architecture gate when a document carries a brief.
