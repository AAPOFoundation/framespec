# Framespec

Framespec is a local MCP server for designing curved steel frames under aluminium panels. It produces geometry, fabrication scores, member and panel schedules, DXF patterns and SVG views.

Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.

MVP: geometry and schedules for review; not for construction

## Install and run

Use Node 25.9 and a local checkout of this repository. TypeScript runs by Node's type stripping; no build step or npm runtime dependency is needed. From the repository root:

```sh
node --version
node packages/mcp/src/server.ts --workspace /absolute/path/to/design-workspace
```

The server uses MCP over stdio and confines design files and exports to that workspace. Configure an MCP client with absolute paths appropriate to the machine:

```json
{"mcpServers":{"framespec":{"command":"node","args":["/absolute/path/to/framespec/packages/mcp/src/server.ts","--workspace","/absolute/path/to/design-workspace"]}}}
```

The client starts the process. Follow [the agent guide](docs/AGENT-GUIDE.md) for checks and remedies, and [the recipes](docs/RECIPES.md) for seven executable recipes with measured results. For independent design.json authors, use [the document reference](docs/DESIGN-DOC.md).

## Tools

| Tool | Action and result |
|---|---|
| design_new | Create an extrude, revolve or patch surface, or recreate an exported spec; returns identity, units, catalogue legend and score. |
| brief_set | Create or steer from a structured brief in one call; returns built dimensions, fabrication score and measured requirements. See [briefs](docs/BRIEF.md). |
| frame_set | Replace section and spacing rules; returns members, used spacings, mass and score. |
| panels_set | Replace sheet and panel-size rules; returns patterns, types, curvature classes and score. |
| design_score | Return the full fabrication scorecard, all profile totals and cost drivers. |
| design_describe | Return a summary or paged members, panels and types. |
| catalog_find | Read sections, sheets, limits or profiles with units and provenance. |
| design_export | Write json, schedule, dxf or svg; return paths, byte counts, hashes and score summary. |

An edit returns a score and fixes. Read it, change one rule and score again before export. A low score does not refuse an edit or export. Calls select the only design by default; name the design when the workspace contains several.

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
node --test packages/mcp/test/docs.test.ts
node judge/check-run.mjs --suite stage --package fs-guide
```

The first command runs instrument selftests, product tests, lint and the fs-mcp stage score. The final command scores this documentation package. The recipes exercise geometry and schedules; read exported views and unresolved joint notes alongside the numeric results.
