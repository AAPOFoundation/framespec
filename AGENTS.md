# Framespec working agreements

Start from the current request and applicable instructions; historical briefs are context. Use Astra 6 when requested without changing unrelated settings. Archive instructions before replacement; this dispatch's previous file is in `.agent-work/fs-guide/instruction-archive/AGENTS.md`. The earlier pre-restart archive is `instruction-archive/astra6-2026-09-11/AGENTS.md`.
Measure space before heavy work; aim for 25 GiB free and pause new heavy generation below 20 GiB. The owner's Naturalist Atlas image-generation exception permits 12 GiB. Keep one task scratch below 10 GiB; ExFAT is for database-free scratch and verified cold archives, never live repositories or dependencies.
Keep source, accepted assets, licences, provenance, manifests, tests and Git data. Never delete active Codex session files or apply unrelated history cleanup. After file-heavy work, measure session storage; above 8 GiB or growth over 2 GiB, run the read-only storage-janitor audit and recommend restarting Codex before archival cleanup. Report space kept, archived, removed and outstanding.
Use bounded subagents only with user or project authorisation. Keep tool output compact.

## Scope and limits

Framespec produces geometry and schedules for review. It does not certify; structural figures are preliminary and a licensed structural engineer must verify the structure before fabrication.

- Change only paths named in the brief. Scratch belongs in `.agent-work/`. Never delete a file: move it to `.agent-work/trash/`.
- `judge/**` and `data/**` are hash-locked. Edit only with explicit path authority; never run `judge/lock.mjs lock`.
- No remote, push, publish or deploy. No credentials or environment files.
- Server/domain code makes no network request, starts no process, prints nothing, reads no clock/random/environment, and writes only inside its workspace. Stdio transport owns protocol output.
- Catalogue and limit data carry source and verified: false until checked; derived properties are computed, never stored. Structural data carries preliminary: true.
- Use Node 25.9 or later (gates run on Node 26.13.1), erasable TypeScript, import type for types and .ts import suffixes; no runtime npm dependencies. Points are [x,y,z] in m, z up; numeric dimensions carry unit suffixes.

## Layout and modules

`packages/core/src/model.ts` defines documents; `design.ts` builds them; `registry.ts` discovers domain folders.
`packages/core/src/modules/` contains catalog, profiles, curve, surface, framing, structure, panels and export.
`packages/mcp/src/` contains stdio transport, workspace/store, tool definitions and handlers; tests are under each package's test folder. `docs/` holds user references.
To add a module, add `modules/<id>/module.ts` with a default descriptor: id, kind, positive integer version, optional requires, init(get), api and probes. Add its tests within authorised paths. Discovery needs no registry edit.
A domain module imports nothing from another module's folder or from the registry. Declare dependencies in requires; receive get in init and use get('<id>').api. Tests may import modules and judge APIs.

## Commands

- `./check.sh`: selftest, product tests, lint and fs-mcp stage score.
- `node --test packages/mcp/test/docs.test.ts`: documentation recipes and contract checks.
- Every `node --test` run carries `--test-concurrency=2`, and a full suite never starts while District Deck captures, Blender or Remotion renders run (owner, 18 Nov 2026: full parallel runs exhausted the 16 GB Mac's memory and two kernel panics followed).
- `node judge/selftest.mjs`: require “instrument intact” before trusting scores.
- `node judge/taste-rubric.mjs` and `node judge/invariants.mjs`: tool quality and invariants.
- `node judge/lint.mjs`: repository rules.
- `node judge/check-run.mjs --suite stage --package <id>`: package acceptance.
- `node judge/check-run.mjs --suite design --input <design.json> --profile all`: score an independent document.
- `node judge/ab.mjs score` or `node judge/ab.mjs params`: A/B checks.
