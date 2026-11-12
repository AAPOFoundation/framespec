# Rationalising double-curved metal cladding for Framespec

Research note, 13 Nov 2026. Confidence marks: **[V]** verified from a source opened for this note; **[R]** recalled from general knowledge or derived here, not checked against an opened source; **[U]** seen only in a search-result snippet, source not opened. Numbers marked [R] or [U] are placeholders until a fabricator or engineer confirms them. Bracketed numbers such as S1 refer to the sources list.

## 1. Rationalisation methods

**Planar quad (PQ), conical and circular meshes.** The surface is covered with quadrilaterals whose four corners lie in a plane, so each panel is flat sheet. Feasibility is decided by face planarity: the distance between the two diagonals divided by the mean edge length. Conical meshes add a node condition (the face planes at each vertex touch a common cone), which gives offset meshes at constant face distance and simpler torsion-free nodes; circular meshes require each quad to have a circumcircle [U, S2]. One cold-bent glass study treats faces above 0.02 on the diagonal measure as unsuitable for flat glass [U, S3]. A deterministic algorithm without external libraries: start from the surface's iso-parametric grid, measure planarity per face, then run a fixed number of Gauss–Seidel sweeps that move each vertex along its normal to reduce the summed squared planarity, with a fairness term and a closeness term to the reference surface. Results stay deterministic if vertex order and the iteration count are fixed [R]. PQ meshes give flat aluminium panels and faceted appearance, so they suit the `conventional-2026` profile when kink angles are acceptable.

**Developable strips (D-strips).** The surface is cut into long strips, each of which is a developable surface that unrolls flat and is bent in one direction only; the D-strip model is the semi-discrete counterpart of a PQ mesh, and conical or circular strip models follow principal curvature lines [V, S4]. Feasibility depends on the Gaussian curvature being near zero within each strip and on the kink between neighbouring strips. A simple algorithm traces strips along one family of principal curvature lines (or a parameter direction), replaces each strip by the ruled surface between its two boundary polylines, and measures deviation and boundary kink. Cone strips, which Framespec already has, are a special case [R]. Curved folding of pre-cut flat sheet (RoboFold, 1.5 mm aluminium, the Zaha Hadid Arum sculpture in Venice) is a commercial route for developable panels [V, S5].

**Mould-reuse clustering for double-curved panels.** Eigensatz et al. (2010) cover a freeform surface with panels drawn from five types (plane, cylinder, paraboloid, torus patch, general cubic). They choose a mould depot, assign panels to moulds, and align each panel to its mould, minimising total cost (mould cost plus per-panel cost) under two thresholds: *divergence*, the spatial gap between adjacent panels, and *kink angle*, the jump in normal across a shared edge [V, S1]. The discrete step is posed as weighted set cover, solved greedily with a log n approximation bound; thresholds start loose (target plus 10 mm and plus 5°) and tighten by 1 mm and 0.5° per iteration [V, S1]. Their default target is 6 mm and 3°, deviation from the reference surface was allowed to reach 10–20 cm for panels averaging 4 m², and the Dongdaemun Design Plaza case had 8,385 panels [V, S1]. Paraboloids and tori are cheaper moulds because they carry families of congruent profile curves; relative mould and panel costs differ by material, which changes the mix of panel types (the paper compares glass and concrete) [V, S1]. A follow-up reports cost savings of up to 60% [U, S6].

**Cold bending.** A flat or single-curved panel is forced elastically onto a curved frame. Feasibility is decided by bending strain t/(2R), which must stay below yield strain σy/E, and for warped quads by the out-of-plane warp at the fourth corner [R]. Zahner cites the Museum of Pop Culture (Gehry, 2000) as cold forming and notes that the result can look less precise [V, S7]. No published metal twist or warp limit was found; the glass literature also reports that no standard exists [U, S8].

**Triangulation.** Every triangle is planar, so feasibility reduces to kink angle and node complexity (six members per node instead of four) [R]. It is the fallback when PQ planarity cannot be met, at the cost of more joints and more node types.

## 2. Forming processes for double-curved aluminium

| Process | Mould | Limit that decides feasibility | Scale and accuracy | Evidence |
|---|---|---|---|---|
| Stretch forming over a fixed die | One die per shape | Uniform membrane strain; automotive guidance asks for at least 1–2% strain across the panel | No architectural die cost found | [U, S9] |
| Multi-point stretch forming (MPSF) | Reconfigurable pin bed | Pin pitch and interpolator: a soft or thin interpolator dimples the sheet (2–10 mm rubber pads studied) | Dongdaemun Design Plaza, 45,133 unique aluminium panels formed in 1 year 8 months on a custom MPSF press, laser-trimmed by robot | [V, S10]; dimpling [U, S11] |
| English wheel, hand or robotic | None | Operator skill; overworked metal becomes brittle | Zahner develops robotic wheeling on a KUKA KR270 from Gaussian-curvature analysis (R&D) | [V, S7] |
| Robotic incremental sheet forming (ISF) | None | Wall angle: for SPIF on a 50 mm tool, φmax ≈ 8.5·t + 60.7° (AA3003-O) and 3.3·t + 58.3° (AA5754-O), t in mm | Machina Labs: parts to 3.7 m long, sheet to 6.35 mm, ±max(0.3% of size, 1 mm) as formed, 16 cells in production | [V, S12, S13] |
| Stretch forming plus ISF hybrid | Stacked MDF sub-tools | Process limits measured in tests | DASt/AiF 19831N: two-layer self-supporting panels about 13 kg/m², full-scale prototype | [V, S14] |
| Explosive forming | One-sided mould, water bath | Mould cost | 3D-Metal Forming (Van Campen), Haarlemmermeer pavilion roof; claimed sheet 0.3 mm upward, panels to 8 × 2 m | [U, S15] |
| Hydroforming | One-sided die, fluid pressure | Press bed size | Listed among free-form panel routes; no architectural figures found | [U, S16] |

No opened source gave a minimum bend radius as a multiple of thickness for any of these processes. For ISF the governing quantity is wall angle against the forming direction, since thinning follows roughly t·cos φ and fails near φmax [V, S12]. Single-point ISF can only make concavity that faces the tool, and accuracy falls toward the panel edge [U, S16]. Relative cost: fixed dies are economic only when many panels share a shape; MPSF and ISF trade tooling cost for machine time per panel. A trade-press figure of USD 250–400 per DDP panel was not confirmed [U, S17].

## 3. Robotic fabrication now and in research

- **Sheet, commercial now:** die-less robotic ISF at aerospace accuracy (Machina Labs, two-arm cells, laser-scan closed loop) [V, S13]; robotic curved folding (RoboFold, 2014 status) [V, S5]; reconfigurable MPSF presses at building scale (Samsung C&T, DDP) [V, S10].
- **Sheet, research:** robotic English wheeling (Zahner) [V, S7]; hybrid stretch-formed and ISF sandwich panels (DASt) [V, S14].
- **Curved steel members:** multi-planar robotic tube bending is at architecture-school research scale; one engineering study reports 0.68% mean bend-angle error on aluminium tube, and a preprint notes that robotic bending of steel beams to high accuracy is iterative and costly [U, S18].
- **WAAM nodes:** MX3D printed a 12.2 m stainless bridge (Arup, Imperial College material tests) [U, S19] and claims WAAM parts can be qualified to EN 1090 execution classes; this is a vendor claim, not a certificate for any node [V, S20].
- **Robotic welding of free-form frames:** no source opened; robotic welding of straight-member steel is commercial, and free-form frame welding remains bespoke [R].

## 4. Per-panel quantities to compute

From the 5 × 5 grid Framespec already stores per double panel [R for all formulas]:

1. **Principal curvatures κ1, κ2.** At each interior grid point, fit z = a·x² + b·xy + c·y² in the local tangent frame by least squares over the eight neighbours; κ1, κ2 are the eigenvalues of [[2a, b], [b, 2c]]. Principal radii Ri = 1/|κi|.
2. **Gaussian curvature K = κ1κ2** and mean curvature H = (κ1 + κ2)/2. A discrete cross-check is the angle defect (2π − Σθ) divided by one third of the surrounding triangle area.
3. **Developability defect and membrane strain.** Flattening a geodesic disc of radius r on a surface of curvature K changes its circumference by about K·r²/6 (Bertrand–Diguet–Puiseux), so the in-plane strain a double-curved panel needs is about ε_m ≈ |K|·r²/6, with r the half-diagonal. This is the quantity stretch forming, MPSF and ISF must deliver and that cold bending cannot.
4. **Bending strain** ε_b = t/(2·min Ri), compared with σy/E for cold bending.
5. **Sagitta** s = R − √(R² − (c/2)²) ≈ c²/(8R) for chord c; this measures panel depth for press or robot envelope checks and for flat-sheet cold-bend feasibility.
6. **Mould family.** Quantise (κ1, κ2) and the panel size; two panels share a paraboloid mould when the height difference over the panel, about |Δκ1|·ℓ1²/8 + |Δκ2|·ℓ2²/8, is within the deviation tolerance.
7. **Inter-panel kink angle** (arccos of adjacent edge normals) and **divergence** (maximum gap between adjacent panel edges).

## 5. Recommended `rationalise` capability

**Inputs:** a design id; a target method (`pq`, `strips`, `mould-cluster`, or `auto`); tolerances ε (divergence, m), δ (kink, degrees), and d_max (deviation from reference, m), defaulting to profile values; and an optional process list taken from the profile.

**Algorithm, deterministic and dependency-free:** (1) compute the section 4 quantities per panel; (2) classify each panel as flat (planarity below threshold), single (|K|·r²/6 below the cold-bend strain and one κ near zero), or double; (3) for the double panels, generate one candidate paraboloid mould per panel from its centre curvatures, and for each candidate list the panels it covers within ε and d_max; (4) run greedy weighted set cover, choosing the mould with the lowest (mould cost + n·panel cost)/n at each step, with ties broken by panel id; (5) re-pose each panel on its mould, then remeasure kink and divergence against neighbours; (6) write back `panel.mould`, `panel.process` and measured values.

**Outputs:** the mould depot (id, κ1, κ2, extent, panel count); a per-panel record of process, mould, strain, kink and divergence; the panel counts per class; and the score.

**Judge checks:**

| Check | Measure | Suggested threshold | Origin |
|---|---|---|---|
| `panel-formable` | share of panels whose ε_m, ε_b, sagitta and wall angle fall within the assigned process | 1.0 critical; ISF wall angle from the S12 formulas; cold-bend ε_b < σy/E | S12 [V]; σy/E [R]; **placeholder** |
| `kink-angle` | 95th-percentile and maximum kink | ≤ 3° visible faces | Eigensatz default for glass [V, S1]; **placeholder for metal** |
| `divergence` | maximum edge gap | ≤ 6 mm, or the joint width when larger | S1 [V]; **placeholder** |
| `surface-deviation` | maximum distance to reference | profile `surface_tolerance_m` (5 mm today); S1 accepted 10–20 cm | S1 [V]; **owner decision** |
| `mould-reuse` | panels per mould for the double class | score rises from 1 (every panel bespoke) to 10 or more | **placeholder**; the economics come from S1 cost structure |
| `panel-envelope` | developed size and sagitta against the process envelope | ISF 3.7 m length, sheet catalogue sizes | S13 [V]; **placeholder per shop** |

Profile mapping: under `conventional-2026`, double panels are allowed only when they fall in a reused-mould family or within cold-bend limits; under `robotic-forming`, each panel may be bespoke, scored on formability, with mould-reuse weighted low. Every threshold above needs a fabricator to confirm it for the chosen alloy, temper and thickness, and an engineer for wind and fixing loads.

## Sources

- S1 Eigensatz, Kilian, Schiftner, Mitra, Pottmann, Pauly, "Paneling Architectural Freeform Surfaces", ACM TOG 2010. https://infoscience.epfl.ch/record/149373/files/eigensatz_2010_PAF.pdf
- S2 Liu, Pottmann, Wallner, Yang, Wang, "Geometric modeling with conical meshes and developable surfaces", 2006. https://www.geometrie.tuwien.ac.at/ig/publications/oldpub/2006/lhwyw_conical_06/lhwyw_conical_06.html
- S3 Gavriil et al., "Computational Design of Cold Bent Glass Façades", 2020. https://arxiv.org/abs/2009.03667 (PDF https://arxiv.org/pdf/2009.03667)
- S4 Pottmann et al., "Freeform surfaces from single curved panels", 2008. https://www.geometrie.tuwien.ac.at/ig/publications/oldpub/2008/panels08/panels.html
- S5 AEC Magazine, "Into the fold". https://aecmag.com/news/into-the-fold/
- S6 Jiang, Pottmann et al., AAG 2020, Weingarten surfaces. https://www.dmg.tuwien.ac.at/geom/ig/publications/aagweingarten/aagweingarten.pdf
- S7 Zahner, "Efficient fabrication of double curves in architecture". http://azahner.com/blog/efficient-fabrication-of-double-curves-in-architecture
- S8 Glass on Web, "Design and Durability of Cold-Bent Insulating Glass Units". https://www.glassonweb.com/article/design-and-durability-cold-bent-insulating-glass-units
- S9 Search results on stretch forming, European Aluminium Association automotive guidance. https://www.open.edu/openlearn/science-maths-technology/engineering-technology/stretch-forming
- S10 Samsung C&T, "The technology behind Seoul's landmark Dongdaemun Design Plaza", 2017. https://news.samsungcnt.com/en/features/engineering-construction/2017-06-the-technology-behind-seouls-landmark-dongdaemun-design-plaza/
- S11 Paunoiu, multipoint forming. https://www.if.ugal.ro/old/TMB/2011/V1/L01_Paunoiu.pdf
- S12 IMEKO TC10 2019 paper on SPIF of AA3003 and AA5754. https://imeko.org/publications/tc10-2019/IMEKO-TC10-2019-006.pdf
- S13 Machina Labs, capabilities. https://machinalabs.ai/capabilities
- S14 DASt report 2022/5, AiF 19831N, flexible production of thin sheet panels. https://dast.deutscherstahlbau.de/fileadmin/user_upload/DASt_Short_Report19831N.pdf
- S15 MaterialDistrict, "Explosion forming" and "3D Metal". https://materialdistrict.com/article/explosion-froming/
- S16 Journal of Facade Design and Engineering, free-form envelopes review (fde0031). https://content.iospress.com/articles/journal-of-facade-design-and-engineering/fde0031 ; Springer chapter on ISF. https://springerlink.bibliotecabuap.elogim.com/10.1007/978-3-319-04663-1_3
- S17 The B1M, DDP video. https://www.theb1m.com/video/transforming-dongdaemun-design-park-plaza-with-bim
- S18 Robotic tube bending: ACSA 2022 https://www.acsa-arch.org/proceedings/Annual%20Meeting%20Proceedings/ACSA.AM.110/ACSA.AM.110.24.pdf ; 6-DOF flexible bending https://ouci.dntb.gov.ua/works/4OkJQyz4 ; steel beam preprint https://10wvvw.easychair.org/publications/preprint/c9Kt/open
- S19 Metal AM, "MX3D unveils its additively manufactured bridge". https://www.metal-am.com/mx3d-unveils-its-additively-manufactured-bridge-in-amsterdam/
- S20 MX3D, construction. https://mx3d.com/industries/construction/

## Not verified

- Conical and circular mesh properties: offset meshes, torsion-free nodes (S2, snippet only).
- The 0.02 planarity measure for flat glass and the 65 MPa cold-bent glass stress limit (S3; the opened abstract gives neither number).
- Eigensatz follow-up cost saving of up to 60% (S6).
- No standard metal or glass cold-bend warp limit exists (S8, snippet).
- Stretch forming minimum 1–2% strain (S9, automotive guidance, snippet).
- MPSF dimpling and the 2–10 mm interpolator thickness (S11).
- Explosive forming details: one-sided mould, Haarlemmermeer roof, 0.3 mm sheet, 8 × 2 m panels (S15; page returned 404).
- Hydroforming as an architectural route; ISF concavity and edge-accuracy limits (S16; pages refused).
- DDP cost of USD 250–400 per panel (S17).
- Robotic tube bending accuracy of 0.68% and steel beam bending cost (S18).
- MX3D bridge length and mass and the Imperial College tests (S19).
- All [R] items: every formula in section 4, the cold-bend criterion t/(2R) < σy/E, triangulation node counts, the commercial status of robotic welding for free-form frames, and the PQ optimisation sketch.
- No opened source gave minimum radius against thickness, maximum panel size or cost per panel for stretch forming, the English wheel, explosive forming or hydroforming.
