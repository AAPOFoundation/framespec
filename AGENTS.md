# Framespec

An MCP server through which agents design curved buildings that can be fabricated: a steel frame under aluminium panels,
scored against fabrication profiles, with member and panel schedules. It does not certify; a licensed structural engineer
signs off a real building, and every structural figure here is preliminary.

## Commands

- `node judge/check-run.mjs --suite stage --package <id>` scores the repository for a package; `--suite design --input <design.json> --profile all` scores one design.
- `node judge/selftest.mjs` tests the judge itself and prints its kill rate. `node judge/lint.mjs`, `node judge/invariants.mjs`, `node judge/taste-rubric.mjs`, `node judge/ab.mjs score|params` are the parts.

## Hard limits

- Change only the paths your brief names. Scratch goes under `.agent-work/`. Never delete: move unwanted files to `.agent-work/trash/`.
- `judge/**` and `data/**` are hash-locked. Never edit them unless your brief names the path, and never run `judge/lock.mjs lock`.
- A domain module imports nothing from another module's folder or from the registry; it receives `get` in `init`.
- Server code makes no network request, starts no process, prints nothing and writes only inside its workspace.
- Catalogue and limit values carry `source` and `verified: false` until a person checks a published table. Derived properties are computed, never stored.
- No remote, push, publish or deploy. No credentials or environment files.
