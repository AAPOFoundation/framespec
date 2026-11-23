# Old-task geometry controls

`baseline.json` contains actual check-run reports captured on base 68e5831 before any new pilot files were added. Every invocation used `~/Worktrees/framespec-scratch/testlock.sh ~/Worktrees/framespec-scratch/bin/node25`. All 44 captures report an intact selftest and lock; input SHA-256 digests bind the saved export bytes under `captured/`.

The six good controls in `manifest.json` clear check-run and every stated geometry fact. Five are unchanged saved exports; the free control is a newly saved accepted product export rebuilt from a saved spec because none of 892 searched candidate JSON paths supplied a 1 m edge / 3 m crown control within 2%. The manifest records its exact reproducible transformation. It is not claimed as a successful historical agent run.

Each task's `bad/design.json` fails exactly its named geometry fact. Five seeds minimally edit the control's export while deliberately retaining original claims. The pavilion seed is the real entrance-dropped export. Edited seeds do not claim captured fabrication acceptance. Tests separately prove that an accepted fabrication verdict cannot rescue a failed geometry fact.

The focused tests replay the actual captured verdicts, verify input hashes, and recompute current design totals under the same profile, ratchet best and quarantines. They do not disable the live instrument gate. Adding these authorised pilot files changes the existing hash lock; only the orchestrator may reseal after review. No lock, bar, weight, existing task, tolerance or product file was changed.

Run after the orchestrator's normal review/reseal:

```sh
~/Worktrees/framespec-scratch/bin/node25 judge/pilot/score-old.mjs <run-folder> <task-id> --json
```

The CLI wraps its own check-run child with testlock and node25. Run folders use `ws/**/exports/latest/design.json`, a sole other saved export, or explicit `run.json` with an `export` path. Fixture folders may contain `design.json` directly. The scorer never regenerates the run's export or accepts a caller-supplied score file.

Focused tests only:

```sh
~/Worktrees/framespec-scratch/testlock.sh ~/Worktrees/framespec-scratch/bin/node25 --test --test-concurrency=2 judge/pilot/score-old.test.mjs
```

See [saved-runs.md](saved-runs.md) for all 32 saved-run decisions and [saved-runs.json](saved-runs.json) for measurements. Geometry requirements and their literal prompt quotations are in `judge/ab/old-tasks-geometry.json`; its bytes are pinned in the scorer because the existing lock list does not cover that new ab file.
