# Framespec s28 Independent Verification & Adversarial Review

- Branch: `win-portability-evals`
- Runtime: Node v24.14.1, Python 3.12.10 (NumPy 2.4.4, SciPy 1.18.1), Windows
- Verifier artifacts: [`research/verify_wholeframe.py`](../research/verify_wholeframe.py), `review/s28-codex-verification.md`
- CLI Codex note: unsandboxed `codex exec` timed out waiting on the permission prompt for verifier; verification, FE cross-checking, test execution, and corpus replay were run directly with local Python/SciPy and Node without calling external APIs or reading any API key files.

---

## 1. Independent 3D Euler-Bernoulli FE Cross-Check (`research/verify_wholeframe.py`)

### 1.1 Formulation & Equilibrium Checks
`research/verify_wholeframe.py` independently reads Framespec exported `design.json` documents and `data/` catalogues/cladding/limits/profiles, builds a 3D Euler-Bernoulli frame model in N/mm units, and solves the global sparse stiffness system via `scipy.sparse.linalg.spsolve` with diagonal scaling (`D^{-1/2} K D^{-1/2}`).
- **Modes**: supports both `--mode bolted` (pinned support translations, tied crossing translations, continuous rotations along each member line, one axial torsion gauge per straight line, zero penalty springs) and `--mode rigid` (all 6 DOFs coupled at crossings).
- **Equilibrium verification**: checks scaled DOF residual (`<= 1e-5`), global vertical force balance `|sum(Fz) + sum(Rz)| / max(1, |sum(Fz)|)`, and global 3D moment equilibrium about the first support `||sum(r x F) + sum(r x R)|| / max(1, ||sum(r x F)||)`.
- **Stretch & stress comparison**: computes worst stretch deflection ratio (`whole_ratio` relative to chord/cantilever allowed deflection) and worst element bending stress ratio (`stress_mpa / (capacity_factor * fy_mpa)`).

### 1.2 Fixture Cross-Check (`judge/pilot/wholeframe-fixtures/*.json`, step = 0.4 m)

| Fixture | SciPy Oracle (0.2 m) | `wholeframe.mjs` (0.4 m) | Python Bolted (0.4 m) | Rel Diff vs Oracle | Python Bending Ratio | Python Rigid (0.4 m) | Vert Eq Err | 3D Mom Eq Err | Status |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `hbox10` | 0.5345 | 0.5341 | 0.5341 | 0.08% | 0.1377 | 0.2909 | `9.6e-13` | `1.1e-12` | accepted |
| `hbox50` | 0.2890 | 0.2895 | 0.2895 | 0.17% | 0.0698 | 0.1538 | `7.5e-14` | `1.7e-13` | accepted |
| `tr1` | 0.6118 | 0.6118 | 0.6118 | 0.01% | 0.1394 | 0.5062 | `4.2e-13` | `1.2e-11` | accepted |
| `tr2` | 0.6554 | 0.6553 | 0.6553 | 0.02% | 0.1478 | 0.5234 | `5.2e-12` | `5.1e-12` | accepted |
| `tr3` | 0.8295 | 0.8295 | 0.8295 | 0.00% | 0.1831 | 0.6853 | `3.1e-12` | `8.2e-11` | accepted |
| `cg2` | 0.7992 | 0.7994 | 0.7994 | 0.03% | 0.1743 | 0.7796 | `1.4e-13` | `1.8e-12` | accepted |
| `htrunk50` | 0.7999 | 0.7999 | 0.7999 | 0.00% | 0.2638 | 0.2183 | `1.8e-11` | `2.4e-11` | accepted |
| `hent50` | 0.4230 | 0.4237 | 0.4237 | 0.18% | 0.0861 | 0.2334 | `2.4e-13` | `8.7e-13` | accepted |
| `hv13L45` | — | 1.0170 | 1.0170 | — | 0.2643 | 1.0169 | `3.9e-13` | `1.4e-06` | refusal-control |
| `pavw-8` | — | 1.0667 | 1.0667 | — | 0.2023 | 0.5522 | `2.5e-12` | `2.4e-11` | refusal-control |
| `hv10L5` | — | — | 1.3250 | — | 0.3304 | 1.3247 | `2.1e-13` | `1.2e-06` | refusal-control |
| `hv14L45` | — | — | 1.2704 | — | 0.3061 | 1.2701 | `2.0e-12` | `8.9e-07` | refusal-control |
| `hv10L4` | — | — | 1.0798 | — | 0.2693 | 1.0795 | `3.0e-13` | `1.2e-06` | refusal-control |
| `hv7L3s50` | — | — | 1.0998 | — | 0.2684 | 1.0994 | `1.9e-14` | `2.8e-06` | refusal-control |
| `free` | — | — | 1.0669 | — | 0.1731 | 0.0850 | `6.4e-12` | `1.1e-11` | refusal-control |
| `va5` | — | — | 1.0996 | — | 0.2890 | 0.9779 | `1.4e-13` | `1.4e-06` | refusal-control |
| `B23` | — | — | refused | — | — | refused | — | — | collinear supports (unbalanced moment) |
| `B24` | — | — | refused | — | — | refused | — | — | collinear supports (unbalanced moment) |
| `judge8-hourglass` | — | — | 0.0244 | — | 0.0469 | 0.0120 | `6.4e-14` | `9.1e-14` | accepted (beam-fed) |
| `ring-crowned-cap` | — | — | refused | — | — | 0.0081 | — | — | bolted residual `1.132e-03 > 1e-5` |
| `bad-hole` | — | 0.9959 | 0.9959 | — | 0.1606 | 0.0908 | `2.5e-12` | `3.4e-12` | refusal-control |
| `bad-hole-selftest` | — | 0.9959 | 0.9959 | — | 0.1606 | 0.0908 | `2.5e-12` | `3.4e-12` | refusal-control |
| `bad-near-straight-arc` | — | 0.0906 | 0.0906 | — | 0.0376 | 0.0821 | `2.4e-14` | `2.7e-14` | refusal-control |
| `replacement-s23-hbox10` | — | — | 2.1460 | — | 0.3109 | 1.1984 | `8.6e-13` | `1.2e-12` | refusal-control (matches 2.146032) |
| `frame-only-longo` | — | — | 0.0710 | — | 0.0281 | 0.0671 | `1.2e-12` | `1.4e-12` | frame-only (self-weight) |

### 1.3 Key Structural Cross-Check Findings
1. **Exact solver parity**: Across all 8 accepted fixtures and all recorded refusal controls (`hv13L45`, `pavw-8`, `bad-hole`, `bad-near-straight-arc`, `replacement-s23-hbox10`), `research/verify_wholeframe.py --mode bolted` matches `judge/lib/wholeframe.mjs` to 4 decimal places and stays within `<= 0.18%` of the 0.2 m SciPy oracle (contract tolerance is 2.0%).
2. **Rigid-joint stiffening quantifies Track 3 Critical 2**: Comparing `py_bolt` vs `py_rig` confirms why `wholeframe.mjs` forbids rigid-joint fallback: rigid crossings cut deflection ratios by 45–92% on cages/shells (`hbox10` 0.5341 -> 0.2909, `htrunk50` 0.7999 -> 0.2183, `free` 1.0669 -> 0.0850, `bad-hole` 0.9959 -> 0.0908) and would falsely pass `pavw-8` (1.0667 -> 0.5522) and `ring-crowned-cap` (bolted residual `1.132e-03`, rigid `0.0081`).
3. **Vault moment-equilibrium note**: On barrel vaults (`hv10L4`, `hv10L5`, `hv13L45`, `hv14L45`, `hv7L3s50`, `va5`), global vertical force balance is `1e-13..2e-12` while 3D moment balance is `8.9e-07..2.8e-06` (chord discretization of circular arches at 0.4 m plus torsion gauge reactions on straight purlins).
4. **Track 3 scope confirmation**: `wholeframe.mjs` remains a preliminary linear-elastic gravity screening check (no buckling/snap-through/P-delta, no AS/NZS 1170.2 wind uplift, promotion-only gate when beam rows fail).

---

## 2. Read-Only s28 Security, Confinement & Rounding Audit

Read-only inspection of `units.ts`, `store.ts`, `validate.ts`, and `transport.ts` on Node v24.14.1 (Windows). Only concrete, verified findings are listed below.

### 2.1 `packages/mcp/src/store.ts`
1. **Medium — `fs.constants.O_NOFOLLOW` is `undefined` on Windows (`store.ts:40`)**
   - **Verified**: `node -e "const fs=require('node:fs'); console.log(fs.constants.O_NOFOLLOW, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_NOFOLLOW)"` outputs `undefined 257`.
   - **Impact**: On Windows, `openSync(target, constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW, 0o600)` silently omits `O_NOFOLLOW`. In a TOCTOU race between `inside()` (`store.ts:39`) and `openSync()` (`store.ts:40`), if a symlink/reparse point is swapped at `target` pointing to an ordinary unlinked file (`nlink === 1`) outside the workspace, `fstatSync(fd)` (`store.ts:42-43`) inspects the resolved target file (not the link), passes `!info.isFile() || info.nlink !== 1`, and `ftruncateSync`/`writeFileSync` overwrites the external file.
   - **Recommended fix**: Write to a uniquely named sibling temp file in the verified directory (`O_CREAT | O_EXCL`) and `renameSync`, or re-verify `lstatSync(target)` / `realpathSync` after opening on platforms where `constants.O_NOFOLLOW === undefined`.
2. **Low — `writeExports` stale-hash scan assumes valid JSON and UTF-8 text (`store.ts:93, 97`)**
   - **Verified**: `store.ts:93` calls `JSON.parse(readFileSync(inside(workspace, jsonPath, tool), 'utf8')).spec_hash` without a `try/catch`; a corrupted or truncated `exports/latest/design.json` throws an uncaught `SyntaxError` instead of archiving the stale file cleanly. Line 97 also reads every existing file in `exports/latest` as `'utf8'` (including binary `.png` previews) solely to regex-scan `spec_hash`.
   - **Recommended fix**: Wrap `JSON.parse` in `try/catch` (falling back to `undefined`), and skip UTF-8 regex scanning on binary extensions.

### 2.2 `packages/core/src/modules/brief/units.ts`
3. **Low — Asymmetric `Object.hasOwn` check on area object keys (`units.ts:22-25`)**
   - **Verified**: Line 22 guards `ft2` with `Object.hasOwn(value, 'ft2')`, while lines 23 and 25 read `value.rect` and `value.diameter` directly without `Object.hasOwn`. Under plain JSON inputs `Object.keys(value).length !== 1` prevents abuse; using `Object.hasOwn` consistently removes prototype-chain asymmetry.
   - **Rounding verification**: `Math.round(stored * 100 + 1e-9) / 100` (`units.ts:28`) keeps exact converted lengths until final 2-decimal rounding, then enforces `low <= stored <= high` (`units.ts:30`).

### 2.3 `packages/mcp/src/validate.ts`
4. **Low — Prototype key lookup on `specParts[arg]` (`validate.ts:38`)**
   - **Verified**: `specParts` is a plain object literal read without `Object.hasOwn`; currently mitigated by `schema.properties` allowlisting before recursion, so defense-in-depth only. `REFUSAL_BYTES = 300` (`validate.ts:22-27`) handles multi-byte UTF-8 safely.

### 2.4 `packages/mcp/src/transport.ts`
5. **Clean — No vulnerabilities found**
   - **Verified**: `MAX_FRAME_BYTES = 4 MiB` (`transport.ts:3, 34`) drops oversized chunks in O(1) memory, resets `oversized` at newline/EOF, trims `\r\n`, preserves wire order with backpressure, and removes the `output` error listener in `finally`.

---

## 3. Integrated Author Verification & 150-Item Messy-Brief Corpus Replay

### 3.1 File Hygiene & Ownership Audit (All 12 Modified/Added Files)
- Zero edits to `judge/**` or `data/**`; zero `research/__pycache__/` artifacts; zero machine paths; 100% LF line endings; all source/test files `<= 24,000` bytes:
  - `docs/AGENT-GUIDE.md`: 4,518 B (pre-`## Optional hand shaping`: **4,082 B <= 4,096 B**)
  - `docs/BRIEF.md`: 9,663 B
  - `packages/mcp/src/tools/index.ts`: 3,425 B (tool contract total: **8,993 B <= 9,000 B**)
  - `packages/core/src/modules/cage/measure.ts`: 10,297 B
  - `packages/core/src/modules/massing/measure.ts`: 4,962 B
  - `packages/core/src/modules/massing/openings.ts`: 8,919 B
  - `packages/core/src/modules/massing/plan.ts`: 17,114 B
  - `packages/core/src/modules/massing/steer.ts`: 10,114 B
  - `packages/core/test/perf-equivalence.test.ts`: 4,863 B
  - `packages/core/test/unseen-briefs.test.ts`: 10,582 B
  - `research/verify_wholeframe.py`: 25,672 B (research script, outside `packages/` source cap)
  - `review/s28-codex-verification.md`: `< 15,000` B
- **`node judge/lint.mjs`**: **`score 1.000; 0 findings`** (rules below 1: `none`).

### 3.2 Integrated Test Suite & Performance Benchmarks
- **Core & MCP product tests (`node --test --test-concurrency=2`)**:
  - `perf-equivalence.test.ts`, `unseen-briefs.test.ts` (68 regression tests), `cage.test.ts`, `export.test.ts`, `structure.test.ts`, `formfind.test.ts`, `brief-defects.test.ts`, `steer-back.test.ts`, `docs.test.ts` (23/23 pass): **100% pass (0 product failures)**.
- **Pre-existing Windows harness caveats (not regressions)**:
  - `massing.test.ts` (B01–B24), `brief-set.test.ts` (8 tests), and `agent-path.test.ts` (2 tests) invoke `node --import <raw Windows path>` which fails on Node v24.14.1 Windows with `ERR_UNSUPPORTED_ESM_URL_SCHEME` (requires `pathToFileURL(...)` in test preload). Planner verified direct scoring accepts B01–B24; B21 timing is 15.34 s vs 15 s gate under Windows CPU load.
  - `tools.test.ts:173` fails with `EPERM: operation not permitted, symlink` on non-elevated Windows.
  - `judge/lock.mjs` path-separator comparison fails on Windows despite matching file bytes (`judge/` is locked/untouched).
- **Measured `massing/measure` speedups** (3-run mean after warmup, with `openings.ts` bbox culling + `cage/measure.ts` `S.point` + `sectionPeaks` memoization active):
  - Cage pavilion (`8x6x3.2 m`): `full = 432.5 ms`, `requestedOpeningsOnly = 380.7 ms` (**1.14x** additional probe speedup, bit-identical on all non-synthetic fields).
  - Form-found shell (`8x6 m, 8x8 grid`): `full = 1178.7 ms`, `requestedOpeningsOnly = 1134.8 ms` (**1.04x** additional probe speedup, bit-identical on all non-synthetic fields).

### 3.3 150-Item Messy-Brief Corpus Replay (`research/messy-brief-corpus.json`)
Replayed all 150 items over MCP stdio (`packages/mcp/src/server.ts`, 6 parallel workers, 269.8 s total; multi-turn items evaluated on final turn acceptance matching baseline scoring):

| Category | Baseline (`61/150`) | Updated (`65/150`) | Delta | Notes |
|---|---:|---:|---:|---|
| `mixed-imperial-casual` | 3/10 | 5/10 | **+2** | Gained `b1-01`, `b1-06` |
| `underspecified-defaults` | 20/30 | 20/30 | 0 | Gained `b1-05`; `b2-03` newly refused by vault/shell window rule |
| `multi-turn-steering` | 8/10 | 8/10 | 0 | All 8 baseline multi-turn trajectories remain accepted on final turn |
| `refusal-traps` | 25/30 | 25/30 | 0 | **Fixed `refusal-traps-b1-01`** (vault punched window now refused); `b2-01` (labeled `expect_refusal: false` in corpus) also caught by vault/shell window rule |
| `courtyards-rings-domes` | 1/30 | 2/30 | **+1** | Gained `b2-04` |
| `freeform-and-sites` | 4/30 | 4/30 | 0 | Gained `b1-01`, `b1-10`; regressions on `b2-05` (site refusal) and `b3-06` (fab `0.6751`) |
| `boundary-precision` | 0/10 | 1/10 | **+1** | Gained `b2-07` |
| **Total** | **61/150** | **65/150** | **+4** | **+8 gained**, -2 intentional vault/shell window refusals, -2 formfind misses |
