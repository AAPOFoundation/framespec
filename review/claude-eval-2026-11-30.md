# Framespec Anthropic Claude (`claude-fable-5-2`) Cross-Family Evaluation & Autonomous Robotic DFM Traces (2026-11-30)

Live cross-family validation of Framespec (`win-portability-evals` `1a3f493`, including Wedge 1 `isf` and Wedge 2 `robot` STEP exporters) on Anthropic **`claude-fable-5-2`** across **33 end-to-end trajectories** (168 API calls; 1.26M input, 223k output, 1.49M cache-read tokens).

---

## 1. Cross-Family Paired A/B Pilot (`judge/ab/tasks.json`, `scoreDesign`)

Identical tasks (`vault`, `shell`, `free`, `formfind`), identical raw-docs prompt (`Variant A`), identical Framespec MCP prompt (`Variant B`), and identical hash-locked judge (`judge/lib/score.mjs`) as [openai-eval-2026-11-28.md](openai-eval-2026-11-28.md):

| Model (Provider) | Variant A (no MCP) | Variant B (Framespec MCP) | Lift (B − A) | Multiplier |
|---|---:|---:|---:|---:|
| `claude-fable-5-2` (Anthropic) | 1/8 (12.5%) | **6/8 (75.0%)** | **+62.5 pp** | **6.0×** |
| `gpt-5.6-sol` (OpenAI) | 5/8 (62.5%) | **8/8 (100.0%)** | +37.5 pp | 1.6× |
| `gpt-5.4-mini` (OpenAI) | 0/8 (0.0%) | **6/8 (75.0%)** | +75.0 pp | — |
| `gpt-5.5` (OpenAI) | 8/20 (40.0%) | **13/20 (65.0%)** | +25.0 pp | 1.6× |
| `gpt-5.4` (OpenAI) | 0/8 (0.0%) | **3/8 (37.5%)** | +37.5 pp | — |
| `o3` (OpenAI) | 0/8 (0.0%) | **1/8 (12.5%)** | +12.5 pp | — |
| **Combined Cross-Family (`n = 60` each)** | **14/60 (23.3%)** | **37/60 (61.7%)** | **+38.3 pp** | **2.64×** |

- On `claude-fable-5-2`, Variant B passed **6/6** on `vault`, `shell`, and `free` (2/2 each), failing only on `formfind` (`0/2`), whereas Variant A passed only `1/8` (`vault` rep 1).
- On `vault` rep 1, Variant B succeeded at less than half the conservative token cost of Variant A (`13` fast MCP calls vs `4` large script-writing passes).

---

## 2. Live Autonomous Robotic-Fabrication Agent Demos (`claude-fable-5-2`)

### Wedge 1 (`format: "isf"` — Machina Labs–class Robotic Incremental Sheet Forming)
- **Result:** **`PASS` (`116/116` panels passing, `0` failed, `33` unique zero-thickness NURBS `.stp` files)** in **9 autonomous tool calls**:
  1. `brief_set` built the 30 m² double-curved organic shelter under `robotic-forming`.
  2. Initial `design_export { format: "isf" }` caught **21/93 panels** exceeding the `3.7 × 1.5 m` cell bed once the `127 mm` clamping border + `80 mm` skirt were added.
  3. Claude autonomously read the teaching fix, steered `panels_set` (`max_width_m: 1.0`) → failures dropped **21 → 2** (`112/114` passing, `P91` at `1.524 m` vs `1.500 m`).
  4. Claude steered a second time (`max_width_m: 0.9`) → re-exported `isf` → **`116/116` passed (`isf.pass: true`)**, worst wall angle **`22.75°`** (`<= 60°`), min cosine-thinned thickness **`2.77 mm`** (from `3.0 mm`), max forming depth **`0.075 m`**, **33 deduplicated ISO-10303-21 `.stp` NURBS surfaces**.

### Wedge 2 (`format: "robot"` — Tube-Laser / Robotic Weld / MX3D WAAM Nodes + Wind Uplift)
- **Result:** **`PASS`** in **3 autonomous tool calls**:
  - `brief_set` → `design_export { format: "robot" }` verified **20/20 members passed**, routed all **74/74 spatial spline crossings** to `MX3D`-class **`waam-node`** `.stp` files (worst pairwise angle **`50.41°`** at `connection-70`), exported **75 valid ISO-10303-21 `.stp` files** (`frame-assembly.stp` + 74 standalone `+Z` print-oriented `node-*.stp`), and computed preliminary AS/NZS 1170.2 wind uplift (**`20.66 kN` net uplift**, **`1.72 kN/support`** tie-down tension across 12 supports, `preliminary: true`, `verified: false`).

---

## 3. Unseen Real-World Forum Briefs (`judge/ab/brief-tasks-unseen.json`, 15 posts)
- **`claude-fable-5-2`:** **`7/15 (47%)`** accepted on both fabrication and architecture totals (`U18`, `U21`, `U38`, `U28`, `U09`, `U06`, `U10`) in **`2.1` average tool calls** — matching `o3` (47%) and close behind `gpt-5.6-sol` (53%) and `gpt-5.5` / `gpt-5.4` (50%).
- Combined total live runs across both reports: **681 live runs across 9 models (8 OpenAI + 1 Anthropic)**.
