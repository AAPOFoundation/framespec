# Framespec

**Framespec** is a zero-dependency TypeScript MCP server that acts as a deterministic **Design-for-Manufacturability (DFM) compiler** between AI agents and curved-metal fabrication cells — compiling plain-English architectural briefs into structurally screened frames, rationalised aluminium cladding, and **ISO-10303-21 `.stp` (STEP)**, DXF, SVG, CSV, and DSTV `.nc1` fabrication packages.

Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.

MVP: geometry, DFM checks and fabrication schedules for review; not for construction.

![Framespec interactive 3D preview showing 21/93 ISF panel failures steered to 116/116 pass with 74 WAAM nodes](docs/media/dfm-before-after.png)

## Try It in 5 Seconds (No MCP Client Needed)

```sh
node tools/demo.mjs
```

Compiles a `9.2 × 9.2 × 3.5 m` double-curved steel & aluminium shelter, catches **21/93** oversized ISF panels, steers `max_width_m` to **116/116 pass**, writes **108 ISO-10303-21 `.stp` files** (`33` NURBS panels + `frame-assembly.stp` + `74` WAAM `node-*.stp`), and outputs offline `preview.html` files with interactive 4-stage build, robotic ISF/WAAM, and DFM playback.

- **Zero-install browser showcase:** open [`docs/demo/index.html`](docs/demo/index.html) (or enable GitHub Pages on `docs/demo/`).

## Why Framespec (Cross-Family Empirical A/B Proof)

Across **681 live runs on 9 models (8 OpenAI + Anthropic Claude `claude-fable-5-2`)** ([openai-eval-2026-11-28.md](review/openai-eval-2026-11-28.md), [claude-eval-2026-11-30.md](review/claude-eval-2026-11-30.md)), pairing LLMs with Framespec's deterministic physics judge and teaching refusals more than doubled buildable designs across both model families:

| Paired A/B (`judge/ab/tasks.json`) | Variant A (raw spec docs) | Variant B (Framespec MCP) | Lift |
|---|---:|---:|---:|
| **Combined Cross-Family (`n = 60` each, 6 models)** | 23.3% (14/60) | **61.7% (37/60)** | **2.64×** |
| Anthropic `claude-fable-5-2` (`n = 8` each) | 12.5% (1/8) | **75.0% (6/8)** | **6.0×** |
| OpenAI 5-model cohort (`n = 52` each) | 25.0% (13/52) | **59.6% (31/52)** | **2.38× (−25% cost)** |

- **Live autonomous robotic DFM steering (`claude-fable-5-2`):** autonomously caught **21/93** failing ISF panels, steered `panels_set` twice (`max_width_m: 1.0 → 0.9`) to **`116/116` passing** (`33` NURBS `.stp` files), and exported **75 `.stp` files** (`frame-assembly.stp` + `74` WAAM `node-*.stp`) on `format: "robot"`.
- Independent 3D Euler-Bernoulli FE cross-check ([research/verify_wholeframe.py](research/verify_wholeframe.py)): all 8 accepted whole-frame fixtures match the 0.2 m SciPy oracle within **≤ 0.18%** (equilibrium ≤ `1e-11`).
- Includes a 150-item locally replayable messy-brief regression corpus ([research/messy-brief-corpus.json](research/messy-brief-corpus.json)).

## Robotic Fabrication Wedges (`isf` & `robot`)

Beyond conventional schedules (`json`, `schedule`, `dxf`, `svg`), `design_export` includes two agent-to-robotic-cell DFM compilers emitting real ISO-10303-21 (AP214) `.stp` geometry in millimetres:

- **`format: "isf"` — Robotic Incremental Sheet Forming (Machina Labs–class):** Computes an optimal forming plane per panel, checks `<= 60°` wall angles (including boundary tangents), cosine thinning ($t = t_0 \cos\theta$), clamping border + skirt clearance against a `3.7 × 1.5 × 1.27 m` cell envelope, and emits deduplicated zero-thickness NURBS `<type>.stp` surfaces + `isf-manifest.json`.
- **`format: "robot"` — Tube-Laser, Robotic Weld & WAAM Nodes (BLM / Path / MX3D–class):** Checks hollow-section OD/length/bend limits, computes 3D weld-torch accessibility cones (`>= 35°`), synthesizes self-aligning `laser-cope-tab` joints or routes spatial/acute nodes to 3D-printed `waam-node` `.stp` files, runs preliminary AS/NZS 1170.2–style wind-uplift tie-down screening, and exports `frame-assembly.stp`, `node-*.stp`, `weld-seams.json`, and `robot-manifest.json`.

## Install and run

Use Node 25.9 or later (gates run on Node 26.13.1; also verified on Node 24.14.1 on Windows) and a local checkout of this repository. TypeScript runs by Node's type stripping; no build step or npm runtime dependency is needed. From the repository root:

```sh
node --version
node packages/mcp/src/server.ts --workspace /absolute/path/to/design-workspace
```

The server uses MCP over stdio and confines design files and exports to that workspace. Configure an MCP client with absolute paths appropriate to the machine:

```json
{"mcpServers":{"framespec":{"command":"node","args":["/absolute/path/to/framespec/packages/mcp/src/server.ts","--workspace","/absolute/path/to/design-workspace"]}}}
```

The client starts the process. Read the short first section of [the agent guide](docs/AGENT-GUIDE.md): extract the sentence into `brief_set`, read both totals and `try`, steer with changed fields, then export. [Hand shaping](docs/HAND-SHAPING.md) and [the recipes](docs/RECIPES.md) are optional. For independent design.json authors, use [the document reference](docs/DESIGN-DOC.md).

## Tools

| Tool | Action and result |
|---|---|
| brief_set | Create or steer from a structured brief in one call; returns built dimensions, fabrication score and measured requirements. See [briefs](docs/BRIEF.md). |
| design_new | Optional hand shaping: create a surface or recreate an exported spec; returns identity, units, catalogue legend and score. |
| frame_set | Replace section and spacing rules; returns members, used spacings, mass and score. |
| panels_set | Replace sheet and panel-size rules; returns patterns, types, curvature classes and score. |
| design_score | Return the full fabrication scorecard, all profile totals and cost drivers. |
| design_describe | Return a summary or paged members, panels and types. |
| catalog_find | Read sections, sheets, limits or profiles with units and provenance. |
| design_export | Write `json`, `schedule`, `dxf`, `svg`, `isf` (NURBS `.stp`), or `robot` (3D frame/node `.stp`), each with `preview.html`. Return paths, bytes, hashes, DFM summaries and both totals. |

A brief edit returns built dimensions, fabrication and architecture totals, changes, and a tested `try` call or null. Read both totals before steering or export. A low score does not refuse an edit or export. Calls select the only design by default; name the design when the workspace contains several.

## Profiles

| Profile | Members | Panels | Rules |
|---|---|---|---|
| conventional-2026 (default) | Straight and circular arcs | Flat, cylinder, cone | Catalogue sections only; no printed nodes |
| robotic-forming | Also free 3D paths | Also double curvature | Allows custom sections and printed nodes in scoring |

Every limit in data/profiles/*.json is an unverified parameter. Use catalog_find with kind profiles and kind limits to read the actual rules and values. These profile permissions do not establish shop capability or engineering verification; tools use catalogue sections and leave connections unresolved.

## Scoring

1. Applicable checks score from 0 to 1; total starts with their weighted mean.
2. Acceptance means total ≥ bar; the initial design bar is 0.8, not a construction release.
3. The CLI ratchet raises the bar from recorded best scores; only the orchestrator records it. Tool calls do not record a best.
4. The weakest critical check multiplies the mean down; preliminary purlin checks do not cover overall structural strength.
5. The judge and data are hash-locked; selftest verifies the instrument before results are trusted.

## Check the repository

```sh
./check.sh
node --test --test-concurrency=2 packages/mcp/test/docs.test.ts
node judge/check-run.mjs --suite stage --package fs-guide
```

The first command runs instrument selftests, product tests, lint and the fs-mcp stage score. The final command scores this documentation package. The recipes exercise geometry and schedules; read exported views and unresolved joint notes alongside the numeric results.

## License

Copyright (c) 2026 AAPO Foundation. Licensed under **GNU AGPL-3.0** (`AGPL-3.0-only`; see [LICENSE](LICENSE)). Using Framespec to generate designs or `.stp`/`.dxf`/`.nc1` files does not place AGPL on your designs. Commercial licensing is available via `hello@aapo.au`; see [CONTRIBUTING.md](CONTRIBUTING.md) before submitting external PRs.
