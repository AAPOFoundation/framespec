# Structural checking for Framespec: build, delegate or both

Research note, 13 November 2026. Confidence marks: **[V]** verified from a source opened for this note; **[R]** recalled or derived here, not confirmed from an opened source; **[S]** seen only in search-result summaries of secondary sources, so treated as unverified. Source numbers refer to the list at the end.

Today `structure/module.ts` screens only simply supported purlins (5wL⁴/384EI, wL²/8); nothing analyses the frame as a whole.

## 1. Build versus delegate

### A plain TypeScript 3D frame solver

The scope is a direct-stiffness solver with six degrees of freedom per node. It is linear elastic, with 12×12 member matrices, an orientation vector for each member, end releases, supports, load cases and combinations, and recovery of member-end forces. Curved members become chains of straight elements. My estimate for this is 1,500 to 3,000 lines plus the benchmark suite [R]. It is the only option that keeps Framespec's constraints of no runtime dependency, deterministic output and no install step.

Numerical pitfalls [R]:

- **Size.** 20,000 members with about 15,000 to 20,000 nodes gives roughly 100,000 to 120,000 equations. A dense matrix of that order needs about 100 GB, so it is not an option. A banded or skyline (profile) LDLᵀ solve after reverse Cuthill–McKee reordering fits in Float64Arrays of hundreds of MB for ring-and-rib grids. A sparse Cholesky with minimum-degree ordering is smaller but harder to write. Iterative conjugate gradient converges slowly on frame matrices because axial stiffness (EA/L) far exceeds bending stiffness (12EI/L³) when elements are short.
- **Conditioning.** Fine chord subdivision of curved members raises that stiffness ratio. Working in consistent units (N and mm) and scaling each equation by its diagonal before the solve both help. The solver should report the pivot ratio.
- **Mechanisms.** Pinned joints, members that are free to rotate about their own axis, and missing supports produce zero or negative pivots. The solver must stop and name the free degree of freedom. It must never return a number in this case.
- **Determinism and curvature.** Fixed node ordering and single-threaded summation give identical bits; chord error falls with segment count (8 to 16 per quarter-circle to start, measured by the convergence check).

The linear solver cannot do the following [R]: buckling of any kind (Euler, lateral-torsional, or global snap-through); second-order (P-Δ) effects; connection stiffness or strength; shell or membrane action of the cladding; yielding; or dynamics. A linearised buckling eigenvalue (geometric stiffness plus inverse iteration) could be added later, but it still assumes a perfect geometry.

### Established solvers

| Solver | Licence | Input | Running it from Node without a network | Install burden for the user |
|---|---|---|---|---|
| OpenSees | UC Regents licence: free for non-commercial use, or internal use by other entities; commercial distribution needs permission [V, 2] | Tcl script, or Python via OpenSeesPy [R] | `child_process` on a local binary or Python | High, and the licence blocks bundling it in a commercial product |
| xara | BSD-2-Clause; based on the OpenSeesRT distribution [V, 3] | Python, compatible with OpenSeesPy scripts [S, 3] | Spawn Python on a generated script | Medium: Python plus `pip install xara` |
| CalculiX | GPL v2 or later; uses the Abaqus input format [V, 4] | `.inp` text | Spawn `ccx` on a file | Medium: a native binary; beam and buckling steps recalled [R] |
| Code_Aster | GPLv3 [V, 5] | Command file plus mesh | Spawn it, usually inside a container [R] | Very high |
| Frame3DD | GPL v3 or later; text `.3dd`, `.m` or `.csv` input; static, modal, with elastic and geometric stiffness [V, 6] | Text file | Spawn a small C binary | Low; the closest match to Framespec's model |
| PyNite | MIT; P-Δ for frames, plates, modal; `pip install PyniteFEA` [V, 7] | Python API | Spawn Python on a generated script | Medium |
| Karamba3D | Commercial; a Grasshopper (Rhino) plug-in [R; site fetch refused] | Grasshopper definition | Not practical headless | Rhino licence; unsuitable |

Spawning a GPL binary on files is generally treated as aggregation, not linking, though bundling it brings distribution duties [R]. Any delegate makes the result depend on a tool and version the user may not have.

## 2. Benchmarks a script can check

Each benchmark below has a closed form a test can compare to (E is Young's modulus, I the second moment of area, G the shear modulus, J the torsion constant). All neglect shear deformation, and the arch and ring cases also neglect axial shortening, so test sections must be slender.

1. **Cantilever.** A tip load P gives tip deflection PL³/3EI and root moment PL. A uniform load w gives wL⁴/8EI. A tip torque T gives a twist of TL/GJ. [R; standard results]
2. **Simply supported beam.** A uniform load gives 5wL⁴/384EI at mid-span and wL²/8 moment, the formulas already used in `module.ts`. A central point load gives PL³/48EI. [R]
3. **Pinned-base portal frame, horizontal load H at eave level, equal columns.** By antisymmetry each base takes H/2, the knee moments are Hh/2, and the vertical reactions are ±Hh/L, whatever the stiffnesses. With a near-rigid beam, the sway is Hh³/6EI_c. [R, derived]
4. **Three-hinged semicircular arch, radius R.** Statics about the crown hinge gives a thrust of P/2 under a crown point load P, and wR/2 under a uniform load w per horizontal metre. The method (equilibrium of the half arch about the crown) is in [V, 8].
5. **Two-hinged semicircular arch.** The unit-load method, with H equal to ∫M₀y ds divided by ∫y² ds, gives H = P/π for a crown point load. A two-hinged parabolic arch under a uniform load has H = wL²/8f and almost no bending. [R, derived here; S, 9]
6. **Thin ring under diametral load P.** The loaded diameter shortens by (π/4 − 2/π)·PR³/EI ≈ 0.149PR³/EI. The moment is PR/π under the load and about 0.182PR at 90°. [S, 10; R, derived]
7. **Quarter-circle cantilever, tip load out of plane.** The tip deflection is PR³·[π/(4EI) + (3π/4 − 2)/(GJ)], from bending moment PR·sinφ plus torque PR(1 − cosφ). [R, derived] This is the best test of the curved-chain convergence and of member orientation.
8. **Symmetric two-bar space truss.** Bars at angle α from vertical carry P/(2cosα), and the apex deflects PL/(2EA·cos²α). [R, derived]
9. **NAFEMS.** LE1 (elliptic membrane), LE10 (thick plate) and the rest are continuum and plate tests, suited to a later shell stage; reference values sit in a paid NAFEMS document and vendor manuals [S, 11].

## 3. Loads for a preliminary check in Australia

- **AS/NZS 1170.0** sets the combinations; secondary summaries list 1.35G, 1.2G + 1.5Q, 1.2G + Wu + ψcQ and 0.9G + Wu [S, 12], the last usually governing light aluminium roofs [R].
- **AS/NZS 1170.1** sets the imposed roof actions. A distributed value of about 0.25 kPa and a concentrated 1.1 kN for roofs with restricted access are widely quoted [S, 13]. Framespec should read them only from the standard, entered by the user.
- **AS/NZS 1170.2** sets wind. The NCC 2022 WA variation reproduces a regional V500 table with values of 45, 57, 66 and 80 m/s across Regions A to D (C and D as maxima), but the page does not label which value belongs to which region [V, 14]. The basic method is V_R × M_d × (M_z,cat × M_s × M_t) to get a site wind speed, then pressure from the external and internal pressure coefficients. Curved roofs have their own coefficients, which depend on the rise-to-span ratio and vary along the arc [R].
- **AS/NZS 1170.3** sets snow. The NCC defines alpine areas as above 1,200 m AHD in NSW, the ACT and Victoria, and above 900 m in Tasmania [V, 15]. Below those heights, snow can usually be recorded as not applicable, but the user has to confirm it.

**Must stay user input or a marked placeholder:** wind region, terrain category, shielding and topographic multipliers, importance level, curved-roof and internal pressure coefficients, imposed roof action, snow, dead loads of cladding and services, and site altitude. A regional speed may serve as an "assumed for screening" default recorded in the output; Framespec never supplies its own pressure coefficients.

## 4. AS 4100 member checks in outline

In outline: section moment capacity φM_s = φ·f_y·Z_e, where Z_e depends on the compactness class; member moment capacity, reduced for lateral-torsional buckling by α_m and α_s and capped at φM_s; compression capacity α_c·φN_s from the modified slenderness; combined actions through an interaction of N and M; and φ = 0.9 for members [S, 16, 17]. The form α_s = 0.6[√((M_s/M_o)² + 3) − M_s/M_o] appears in Australian Steel Institute (ASI) worked examples [S, 17]. AS 4100 Appendix B and AS/NZS 1170.0 Appendix C give serviceability guidance, and span/250 is a common vertical limit [R].

Honest as a screen, from public mechanics: elastic bending plus axial stress against f_y, deflection against a user-chosen ratio, and KL/r slenderness flags. Leave out until someone holds the standard: α_c curves, compactness limits, α_m tables and interaction equations, which would be transcribed from AS 4100 or paid ASI tables [S, 18] and would look authoritative if wrong.

## 5. Thin shells and gridshells

Domes, barrels and doubly curved grids carry load mainly in membrane compression and fail by global instability (snap-through or local dimpling), which is highly sensitive to geometric imperfections. Practice is a geometrically nonlinear analysis with an assumed equivalent imperfection (GNIA or GMNIA) [S, 19]; tested buckling loads of shells fall well below linear predictions, the reason NASA SP-8007 sets knockdown factors [S, 20]. A linear rib analysis therefore reports small stresses for exactly the structures whose collapse load it cannot see, and it ignores stressed-skin action of the cladding, which can help or overload the fixings.

The scope limit should be explicit and measurable. Flag "global stability not assessed" whenever members carry mostly axial compression (for example, axial stress above half the combined stress in more than 25 % of ribs), when the structure is a single-layer grid curved in two directions, or when an arch rise is below about one tenth of its span (thresholds proposed here [R]).

## 6. Recommendation

**Both, in stages.**

1. **Build** the linear 3D frame solver in TypeScript (skyline LDLᵀ, RCM, mechanism detection, equilibrium check), verified against benchmarks 1 to 8. Output: forces, displacements and elastic stress ratios only.
2. **Export, never execute by default:** CalculiX `.inp`, PyNite or xara script, and Frame3DD `.3dd`, so an engineer can run buckling or P-Δ locally. Nothing is bundled; imported results are tagged with solver and version.
3. **Later:** add a linearised buckling factor in TypeScript, reported only as an upper bound alongside the stage 5 warning.

**Scored judge checks**

1. **Benchmark score.** Each closed-form case is within 0.5 %, or within 2 % for curved chains at the default segment count. The score is the fraction passing.
2. **Equilibrium.** Every load case on every generated model closes to a relative residual of 1e-9.
3. **Convergence.** Halving the segment length changes peak displacement and peak moment by less than 2 %; otherwise the result is flagged.
4. **Determinism.** Two runs produce byte-identical results and an equal hash, and renumbering the nodes changes results by less than 1e-9 relative.
5. **Labelling.** No output lacks the scope notice, an assumed-loads list or (where triggered) the stability flag. The target is zero.
6. **Fixture cross-check.** Stored reference results from Frame3DD or PyNite for three Framespec models agree within 1 %.

**Wording limits.** Results are named "frame screen", "indicative stress ratio" and "under the assumed loads listed". The words "pass", "safe", "adequate", "compliant", "designed to AS 4100/AS/NZS 1170", "certified" and "capacity" are never used for Framespec's own figures, and the judge can grep the output for them. Every result carries this notice: "Linear elastic frame screen under assumed loads. Not a design to AS 4100 or AS/NZS 1170; buckling, second-order effects, connections and shell behaviour are not assessed. A licensed structural engineer must design and certify the structure."

## Sources

1. Framespec repository: README.md, docs/DESIGN-DOC.md, packages/core/src/modules/structure/module.ts (local).
2. OpenSees COPYRIGHT — https://raw.githubusercontent.com/OpenSees/OpenSees/master/COPYRIGHT
3. xara repository — https://github.com/peer-open-source/xara ; https://xara.so/user/guides/install.html
4. CalculiX — https://www.calculix.de/
5. code_aster source — https://gitlab.com/codeaster/src
6. Frame3DD — https://frame3dd.sourceforge.net/
7. PyNite — https://github.com/JWock82/PyNite
8. Udoeyo, Structural Analysis, Arches and Cables (CC BY-NC-ND 4.0) — https://eng.libretexts.org/Bookshelves/Civil_Engineering/Structural_Analysis_%28Udoeyo%29/01%253A_Chapters/1.06%253A_Arches_and_Cables
9. Two-hinged semicircular arch thrust (secondary) — https://testbook.com/question-answer/a-two-hinged-semi-circular-arches-of-radius-r-carr--60792ea85227db3fd05e1560
10. Pinched ring verification (secondary) — https://solver-docs.pages.dev/verification/pinched_ring ; https://www.eng-tips.com/threads/calculation-for-deflection-of-a-ring-under-compression.146402
11. NAFEMS benchmarks — https://nafems.org/publications/resource_center/p18 ; https://www.seamplex.com/fino/cases/010-nafems-le1
12. Load combinations (secondary) — https://calcs.com/blog/load-combinations-australian-standards ; https://skyciv.com/docs/tech-notes/load-combinations/as-nzs-1170-2002/
13. Roof point load (NZ industry) — https://metalroofing.org.nz/cop/structure/modes-failure
14. NCC 2022 WA Part B2 changes to AS/NZS 1170.2:2021 — https://ncc.abcb.gov.au/editions/ncc-2022/adopted/volume-one/b-structure/wa-part-b2-changes-asnzs-117022021
15. NCC 2022 Volume Two glossary (alpine area) — https://ncc.abcb.gov.au/editions/ncc-2022/adopted/volume-two/1-definitions/glossary
16. AS 4100 summaries (secondary) — https://steelcalculator.pages.dev/reference/au-cb-factor/
17. ASI, Steel Structures Sample Worked Problems to AS 4100 — https://www.steel.org.au/getattachment/a604184d-0d35-4055-9acd-612dcf0c80b5/Steel-Structures-Sample-Worked-problems-to-AS-4100.pdf
18. ASI Design Capacity Tables — https://steel.org.au/resources/elibrary/library/design-capacity-tables-for-structural-steel-volume-2-hollow-sections
19. Gridshell buckling (Politecnico di Torino) — https://iris.polito.it/bitstream/11583/2639183/1/2015_ES_Bruno_Sassone_Venuti_rev_1.pdf ; https://ascelibrary.com/doi/10.1061/JSENDH.STENG-11251
20. NASA SP-8007 Rev 2 — https://ntrs.nasa.gov/citations/20205011530
21. Karamba3D — https://www.karamba3d.com/ (fetch refused)

## Not verified

- The solver size estimate (1,500 to 3,000 lines), memory figures, segment counts, conditioning advice and the list of what a linear solver cannot do: engineering judgement [R].
- OpenSees Tcl/Python input; CalculiX beam elements and buckling steps; code_aster container installs; Karamba licence and host; the GPL aggregation reading.
- xara's OpenSeesPy compatibility (search summary only).
- All closed-form formulas in section 2 except the three-hinged arch method; they are standard results or derived here, and none was checked against an opened reference. The ring formula and the two-hinged arch result appeared only in secondary search summaries.
- NAFEMS reference values and content.
- The AS/NZS 1170.0 combinations, AS/NZS 1170.1 roof values, the region labels on the V500 values, the wind calculation chain and the curved-roof coefficients.
- Every AS 4100 formula, φ value and clause, and the span/250 guidance.
- The gridshell GNIA/GMNIA practice and the NASA knockdown basis (search summaries only).
- The thresholds proposed for the stability flag and the judge tolerances (proposals, not sourced).
