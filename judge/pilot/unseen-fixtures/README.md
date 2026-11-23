# W2 dev controls

Only `w2/dev.json` was imported. The sealed entries are owner-supplied counts and SHA-256 strings; no sealed file is opened. `provenance.json` pins both the source bytes and the imported task projection, before adding `targets`.

`grounding.json` binds every numeric expected field to an excerpt in its prompt. The test extracts numbers from those excerpts and converts feet/inches, rectangular dimensions, diameter/circle area, or the sum of wall and peak heights. Source rounding is checked within 0.005 m or m². Literal Unicode escapes are decoded only for matching excerpts; imported strings remain unchanged.

`perfect.mjs` supplies synthetic two-call transcripts and explicit geometry controls, without the brief planner. It uses the ordinary geometry builder for fabrication, then the judge's measured record. These are scoring controls, not product replay results or independent measurement-oracle tests. All original expected briefs stay unchanged. U38 cannot pass the frozen contract: its room/default 2.4 m headroom requires height_max_m >= 2.7 m, while the source target is 2.5 m. U41 has only use, so the requested non-use-field assertion fails. Neither is skipped or marked TODO.

Run the focused tests:

```sh
~/Worktrees/framespec-scratch/testlock.sh ~/Worktrees/framespec-scratch/bin/node25 --test --test-concurrency=2 judge/pilot/brief-unseen.test.mjs
```

Replay into a fresh task scratch folder (the script refuses an existing run directory):

```sh
~/Worktrees/framespec-scratch/testlock.sh ~/Worktrees/framespec-scratch/bin/node25 judge/pilot/replay-unseen.mjs --dry-run .agent-work/replay-dev --out .agent-work/replay-dev.json
```

The script sends exactly `brief_set {brief: expected_brief}` then `design_export {format:"json",out:"after"}` per fresh workspace, even if brief_set refuses. It saves both raw replies, actual call durations, transcripts, workspace state, exports and scores. A third export is performed by the unchanged `score-brief.mjs` workspace-evidence reader solely for judging; it is not an agent call or included in agent call timing. No model token count or model duration is claimed.

`scoreBriefRun` resolves only the pinned tune IDs and cannot directly accept U IDs. The adapter therefore imports its `workspaceEvidence` and uses its unchanged `scoreEvidence` and `compareBrief` functions with each explicit unseen task. Fabrication/architecture arithmetic, bars, task-authoritative targets and stored-workspace-brief checks are unchanged. The CLI `check-run` instrument/lock attestation is not part of this product verdict: adding the authorised pilot files changes the lock, which only its owner may reseal. The handoff reports the independent fast selftest and lock verification separately. These verdicts do not claim full locked `scoreBriefRun` acceptance.

Exit codes: replay 0 = all accepted, 1 = one or more product refusals, 2 = harness/setup error. A normal refused product run is retained and does not stop later dev tasks.
