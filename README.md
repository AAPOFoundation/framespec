# Framespec

Working name. A connector (MCP server) through which agents in Claude Code and Grok Bot design curved buildings that can be fabricated: a steel frame of standard members under aluminium cladding panels of sizes a fabricator can make.

Status: founding brief only. No code yet.

## The idea, in the owner's words (12 Nov 2026)

- Agent-first: the user prompts, the agent models. Because agents do the modelling, curved forms that are costly to model by hand become a matter of compute.
- The result must be buildable: universally available steel sections and dimensions for the frame, and curvature that respects the sizes of aluminium cladding panels so the panels fit the shape.
- The model carries what fabricators need: member schedules and dimensions for the steel manufacturer, panel dimensions for the cladding fabricator.
- Scale runs from a piece of garden furniture, through a small curved house, to stadiums, museums and large hotels.

## Order of work

1. **Prove the pattern on Worldspec.** Connect the Worldspec terrain connector to Claude Code and confirm that plain prompts produce a landscape. Scripted pilots passed on 11 Nov; a live session in the owner's own Claude Code is the remaining check.
2. **Carry the pattern here.** Reuse what worked: a small set of tools, cells-and-rules validation, deterministic evaluation, refusals that teach, exports with sidecar facts, and the modular check harness (`checks/modules/_template` in Worldspec is the starting point for a second domain).
3. **Start small.** First target: one curved single-storey residential shell, framed and clad, exported with a member schedule and a panel schedule.

## What "correct" will have to mean

These are the rules the connector must enforce before the claim "it can be built" holds. Each is an open design question until specified.

- **Sections:** frame members drawn only from published section catalogues (for example AS/NZS, EN and AISC tables), with real dimensions and masses.
- **Curvature:** every curved member within the bend radius a roller can achieve for that section; every panel within the fabricator's sheet size, minimum radius, and single- or double-curvature limits.
- **Panelisation:** the surface divided into panels with joints, tolerances and fixings, and a count of unique panel types (fewer unique panels costs less).
- **Connections:** each member end resolved to a connection type with clearances.
- **Structure:** load paths closed to the ground, with member checks under the governing code's load cases.
- **Exchange:** exports in formats fabricators accept (IFC and DSTV/NC for steel, DXF or STEP for panels), plus schedules.

## Limit that must stay visible

The connector can produce geometry, schedules and code checks. It does not replace certification: a licensed structural engineer signs off a real building in every jurisdiction, and the output is their input, not their substitute. Product wording must say so.

## Open questions

- Product name.
- First catalogue and code region (Australia is the default assumption).
- Whether structural checking is built in or delegated to an established solver.
- Geometry kernel for curved surfaces (NURBS or subdivision) and how agents address it in few calls.
- Licence (Worldspec uses FSL-1.1-ALv2).
