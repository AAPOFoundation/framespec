# Session regression runs (fs-judge42)

Five fixed tasks cover s25 findings 1–5 / register R01, R02, R03, R06 and R07. Inputs and expected briefs live in `judge/ab/session-tasks.json`; its exact SHA-256 is pinned in `score-session.mjs`. The existing lock-paths list covers `judge/pilot/**`. These additions require the orchestrator's review/reseal; this package never changes the lock or any threshold.

Use Node 25.9. From the repository root:

```sh
~/Worktrees/framespec-scratch/testlock.sh node --test --test-concurrency=2 judge/pilot/score-session.test.mjs
node judge/pilot/score-session.mjs judge/pilot/session-fixtures/steer-back/good steer-back --json
~/Worktrees/framespec-scratch/testlock.sh node judge/pilot/score-session.mjs --dry-run .agent-work/session-replay all --json
```

`--dry-run` replays scripted MCP calls through this checkout's `packages/mcp/src/server.ts` over stdio in **fresh scratch workspaces**. It does not patch the product or skill. The destination must be new (archive a prior run before repeating). Replace `all` with one task id to replay only that row. Documentation rows copy the read-only skill at `~/Worktrees/framespec-plugin/plugins/framespec/skills/framespec-design/SKILL.md`. Exit 0 means all selected rows accepted, 1 means a regression/documentation failure, 2 means a command/setup error. A missing skill is a setup error, never a passing documentation check. No model tokens or durations are invented.

The three session tasks have no new call-count or timing bar. The 60-second transport timeout is only a dead-server guard, not a performance acceptance threshold. Scripted second-commission failure uses the current skill's omitted-selector route; the passing control explicitly chooses an unused name. This is evidence for intent guidance, not a request to change merge-by-default or an agent benchmark.

## Run layout

```text
run.json                 {"workspace":"workspace","design":"design-1"}
transcript.jsonl          complete session, pilot stream-json format
workspace/designs/<id>/state.json
workspace/designs/<id>/exports/<out>/design.json
before/                  accepted B01/import checkpoint, same layout
grown/                  accepted 90 m2 checkpoint for steer-back only
```

`grown/` is a sibling of `before/`. Each checkpoint's transcript ends after its export. The final transcript includes setup and subsequent calls; it includes `type:result` even for scripted runs, with tokens/time absent. State snapshots must be taken at each checkpoint, not reconstructed from the final workspace. Main and checkpoint workspaces are distinct directories. JSON exports must match their transcript SHA-256 and current saved spec/id. The selected design is explicit in `run.json`, so a second commission cannot accidentally score B01's export. For a documentation row the run folder contains `SKILL.md` instead.

The scorer is read-only: it does not run commands from run metadata, call the server, regenerate exports or alter fixtures. It independently computes fabrication and architecture using existing judge functions and task targets, and checks the actual exported geometry. It is a session regression gate, not `check-run` absolute instrument/lock certification. Run `node judge/selftest.mjs --fast` before trusting the judge; integration/reseal and absolute gates remain the orchestrator's responsibility. The current implementation's successful fast selftest is recorded in `.agent-work/selftest-fast-25.log`.

## Gates

- **steer-back:** accepted B01+10×10 setup, accepted 90 m2 checkpoint and ordered successful grow call, accepted final 48 m2 edit on the same design, complete expected brief, same frame/panels/profile, and independently measured usable area within the existing `brief.agreement.area_rel` (0.00025: ±0.012 m2 at 48). The broad architecture floor-area band cannot substitute for this strict agreement.
- **legacy-opening-id:** accepted real `design_new` import of B01 with `entrance`, then accepted headroom 2.8. Other requirements/rules stay fixed. The door may retain `entrance`, or migrate if tool/assistant reply text explicitly names the old and new ids as a migration or gives a complete named drop/add remedy. Tool arguments alone are not disclosure. Geometry and all target requirements must still pass the independent judge.
- **second-commission:** accepted B01 checkpoint, two distinct saved designs, byte-identical original B01 state, accepted second-design edit/export, and **exactly** B16's expected brief in both saved state and export. Even an explicit unstated default is refused here. Both independent totals must pass.
- **skill-growth:** documentation smoke checks for `(1 + p/100)`, asked-area base/measured fallback, consistent numeric percentage examples, and absence of the contradictory unconditional `For growth use 1.2` instruction.
- **skill-hand-totals:** documentation smoke checks for both totals conditioned on a stored brief, architecture explicitly unscored without a brief, and `spec.brief` guidance for exact geometry/named profiles combined with architectural requirements. These are bounded text-contract checks, not a natural-language correctness proof.

## Fixtures and provenance

Each task directory contains `good/` and `bad/` run folders. `manifest.json` pins every captured file and records product revision `8bb33f64614dfe7685a61fd65d315ebbbf0aa32e` and Node v25.9.0. No product file was changed to make a good fixture.

- `steer-back/good`: direct shrink refusal, supported `design_new` surface recovery with `keep:true`, then the identical 48 m2 request succeeds. Saved rules are held. This is a passing recovery control, not a fixed direct path.
- `legacy-opening-id/good`: the first headroom edit refuses; a scripted assistant reply names the complete `entrance` drop / `door` add remedy; the real retry succeeds. The explanation is labelled scripted, not attributed to the product.
- `second-commission/good`: B01 then B16 with `design:"pavilion"`; B01's state is preserved byte-for-byte.
- Session `bad/` folders are unchanged real failing captures of the direct base reproductions. Failing exports remain present, so these failures cannot be explained by missing evidence.
- Documentation `bad/` folders are captured skill text. Documentation `good/` folders are explicitly synthetic corrected text controls; the installed skill is not edited.

`seeds.json` additionally describes focused faults applied to copies of the good evidence in tests, covering every subgate. Synthetic geometry/identity seeds test the scorer and make no claim to be a real product run. Disk-evidence faults use one retained `.agent-work/session-tests/` scratch. Known-good fixtures are never rewritten by tests.

`capture.mjs <fresh scratch> [existing dry-run root]` reproduces captures through the server and creates fixtures only when their destinations do not exist. Archive existing captures first. It retains all real scratch, including preview files; committed fixture copies retain only state, JSON exports, transcripts and provenance. It does not delete anything, reseal the judge or close the measured product/skill issues.
