# Geometry and form: what Framespec should grow into

Research note, 13 Nov 2026. Confidence marks: **(V)** verified from a source opened for this note; **(R)** recalled or seen only in a search-result summary; **(U)** an unverified judgement or estimate by the author. Numbers in square brackets refer to the sources list. Every (R) and (U) claim is repeated in the final section.

## Starting point

Framespec today evaluates one surface: an arc-and-line extrusion or revolution, or one clamped rational bicubic B-spline patch (net at most 64 by 64), framed along iso-parametric lines. The gap to the owner's interest (shells, blobs, branching and folded forms, overhangs) is topological rather than numerical: a single rectangular patch cannot branch, close, hold an opening, or carry a fold, and a 64 by 64 net cannot be written by an agent point by point.

## 1. Representations compared

**Multi-patch NURBS with G1/G2 joints.** This is the fabrication industry's exact format, readable by every CAD system through STEP (V [14][15]). An agent must still lay out a patch adjacency and keep shared edges consistent, which is fragile in JSON (U). G1 across a joint where three, five or more patches meet is hard to construct and is the classic weakness (R). Curvature read-out is exact per patch. Framing on iso-lines works, but iso-lines jump at patch joints (U). A dependency-free implementation is a modest extension of the current evaluator.

**Trimmed NURBS.** Trims give openings and intersections, but a trimmed face is only approximately watertight with its neighbour, and evaluation of the trim boundary needs curve-on-surface inversion (R). Opening layout by trims suits windows in a shell more than it suits branching forms (U). Implementation cost is high: surface-surface intersection is the hardest kernel routine (R).

**T-splines.** Introduced by Sederberg, Zheng, Bakenov and Nasri in 2003; control rows may stop part-way, they convert to NURBS by knot insertion, Autodesk bought the company in 2011 and the patent expired in 2024 (V [11]). Compact, but the T-junction bookkeeping is heavy for an agent and for a small kernel (V [11], U on effort).

**Catmull-Clark and Loop subdivision.** Catmull-Clark generalises uniform bicubic B-splines to arbitrary quad topology; the limit surface is C2 at regular vertices and G1 at extraordinary vertices (V [8]). Loop does the same on triangles, based on a quartic box spline, C2 almost everywhere and C1 at extraordinary vertices (V [10]). Stam showed the limit surface and its derivatives can be evaluated exactly at any parameter through an eigen-decomposition of the subdivision matrix, with published eigenstructures up to valence 50, and on regular regions the result is the ordinary B-spline (V [9]). For an agent this is the most compact free-form vocabulary: a coarse cage of tens of faces describes a branching or closed blob, and openings are removed faces (U). Curvature read-out is exact away from extraordinary points; at them curvature is generally unbounded or undefined, which a fabrication checker must report rather than hide (R). Each cage face is a natural framing and panel cell, so the quad layout comes free with the cage (U).

**Implicit, SDF and level sets.** Smooth-minimum blending of distance fields gives very compact descriptions of blobs and branches (R [27]; the page did not load). Blends are no longer exact distance fields, there is no parameterisation for framing, and a contouring step (marching cubes or dual contouring) produces only a mesh; exactness for fabrication is lost (R). Useful as a sketch input, poor as the record of truth (U).

**Form-found shapes.** Force density (FDM), dynamic relaxation, thrust network analysis (TNA) and particle-spring methods all produce a node network in equilibrium (V [1][6][7]). Inputs are physical and few: a plan net, supports, loads and a stiffness-like ratio. Output is a mesh that must then be fitted by a smooth surface. FDM is linear and therefore deterministic and dependency-free with a sparse solver (V [1]). This is the best agent vocabulary for structurally sensible shells (U).

**Minimal surfaces.** Zero mean curvature, the soap-film shape spanning a boundary; Frei Otto's Munich Olympic roof drew on soap films (V [12]). FDM with uniform force densities and no load approximates a minimal net, so minimal surfaces arrive as a special case of form finding (R).

**Mesh with remeshing.** Most flexible and least exact; curvature is only a discrete estimate (U). Keep meshes as outputs, not as the design record.

## 2. Form finding as agent vocabulary

FDM, published by Schek in 1974 for general networks (R [5]), replaces each bar's force by its force density q = force / length. With that substitution the nodal equilibrium equations become linear in coordinates (V [1]). In words: build the branch-node incidence matrix C (one row per edge, +1 and -1 at its two ends), split its columns into free nodes and fixed nodes, put the force densities on a diagonal matrix Q, and for each of x, y and z solve one sparse symmetric positive definite system, (Cfreeᵀ Q Cfree) X = P − (Cfreeᵀ Q Cfixed) Xfixed, where P is the nodal load (V [1]). Conjugate gradients or Cholesky solve it (V [1]); for nets of a few thousand nodes a plain Cholesky in TypeScript is sufficient (U). With all q positive the result has no fold-overs (V [1]). Scaling every q by s scales the vertical sag by 1/s when loads are vertical and supports are level, which turns a target rise into one division (R, follows from linearity).

Agent inputs, in order of importance: the plan net (a grid or a cage, not raw points), supports (edges, corners or named vertices with heights), a target rise or a global q, a direction ratio of q (stiffer one way), stiffer edge cables for free edges, and a load per square metre. compas_fd exposes almost this set as `fd_numpy(vertices, fixed, edges, forcedensities, loads)` (V [3]); compas_fd and COMPAS are MIT licensed (V [2][4]). Dynamic relaxation adds fictitious nodal masses and damping and iterates to equilibrium (V [7]), which suits nonlinear materials but is iterative and slower (U). TNA restricts the solution to compression within an envelope using reciprocal diagrams and linear optimisation (V [6]).

Why efficient: a shell whose shape follows its load path carries load mainly by in-plane membrane force rather than bending, which allows thin, light sections (R [28]). Pure-compression or pure-tension shells cannot have overhanging free boundaries (R [28]), which matters for the owner's overhang interest: overhangs need mixed-stress forms or stiff edge members (U).

## 3. Import and export

STEP Part 21 is plain text: a header, then numbered entity instances `#n=NAME(...)` referring to each other (V [14]). A B-spline surface needs `B_SPLINE_SURFACE_WITH_KNOTS` with multiplicity lists and, for weights, a complex instance with `RATIONAL_B_SPLINE_SURFACE` (R [15]). Writing an untrimmed face set as an AP214/AP242 shell needs perhaps 30 entity types including product and context boilerplate (U). Reading STEP in general requires an EXPRESS-aware parser and full B-rep topology; reading only Framespec's own output is feasible (U). IGES is 80-column ASCII with S, G, D, P and T sections, last revised as 5.3 in 1996 (V [16]); its rational B-spline surface is entity 128 (R). openNURBS, the 3DM toolkit, is C++ under a zlib-style licence (V [13]); a TypeScript 3DM reader without it would be a reimplementation of a binary chunk format (U).

For an agent-first tool, import matters less than export: agents describe forms rather than edit foreign files (U). Recommend STEP export of untrimmed bicubic patches, a round-trip reader for Framespec's own STEP only, and no general import.

## 4. Text and LLM-driven CAD precedents

Text2CAD (NeurIPS 2024) trained a transformer on about 170k DeepCAD models with generated prompts to emit sketch-and-extrude sequences (R [24]). Text-to-CadQuery argues for Python CadQuery instead of bespoke command tokens because pretrained LLMs already write Python; fine-tuning raised top-1 exact match from 58.8 % to 69.3 % (V [23]). CADCodeVerify found that LLM-written CAD code often runs but misses the requested geometry, and that a vision-language model asking and answering validation questions about renders improved results (V [22]). Zoo first tried direct text-to-B-rep and moved to generating code in its KCL language once that language matured, and stresses keeping design intent across edits (V [25]). Grasshopper with LLMs via MCP and multi-agent Rhino code generation are recent and experimental (R [26]).

Lessons (U): named, few-parameter operations work; long coordinate lists fail; compiling is not correctness, so every call must return measurements (rise, span, curvature range, residuals) and a preview the agent can check; and the description should be regenerable and editable (Framespec's `spec` already is). All published precedents target prismatic mechanical parts; none addresses organic double-curved buildings (R).

## 5. Layout on free forms

- **Geodesic gridshells:** members with zero sideways curvature, so straight planks bend onto the surface only about their weak axis; Pottmann et al. 2010 give level-set and vector-field methods for geodesic patterns (V [17]). Needs smooth metric and geodesic tracing.
- **Principal curvature lines:** discretised as conical meshes, quads with planar faces suited to glass and torsion-free nodes (R [18]). Needs second derivatives and fails near umbilics (R).
- **Asymptotic gridshells:** straight flat lamellas set normal to the surface follow asymptotic curves, which exist only where Gaussian curvature is negative (R [19]); a hybrid with geodesic lamellas is published (R [19]).
- **Chebyshev nets:** equal edge lengths, the geometry of woven fabric and of elastic gridshells actuated from a flat grid (R [21]); a global smooth net exists when total absolute curvature is below 2π, and the bound is sharp (R [20]).

Straight or single-curved members come from geodesic, asymptotic and Chebyshev layouts. All need exact first and second derivatives everywhere, which argues against implicit or raw-mesh records (U).

## 6. Recommendation in stages

**Stage 1: form-found patch.** Add kind `formfind`: an FDM net on a rectangular grid, then a least-squares bicubic fit onto the existing patch type, with the fit deviation reported. Openings are not possible yet; free edges get edge cables.

```json
{"kind":"formfind","plan":{"size_m":[12,8]},"grid":[24,16],
 "supports":{"edges":["u0","u1"]},"edge_q_ratio":4,"q_ratio":[1,1.5],
 "rise_m":3,"load_kpa":1}
```

Checks: (1) a single chain with equal q and equal nodal loads on uniform plan spacing lies on a parabola to 1e-12; (2) equilibrium residual at every free node below 1e-9 kN; (3) mirror-symmetric input gives mirror-symmetric output to 1e-12; (4) doubling grid density reduces fit deviation and changes the rise by under 1 %; (5) scaling all q by 2 halves the sag exactly; (6) repeated runs give byte-identical design hashes.

**Stage 2: subdivision cage.** Add kind `cage`: a Catmull-Clark control cage built from a primitive plus named operations, with exact limit evaluation by Stam's method. This brings branching, openings, closed bodies and overhangs. Faces receive deterministic ids returned by the tool; framing and panels follow each face's limit iso-lines.

```json
{"kind":"cage","base":{"box_m":[10,6,3],"divisions":[3,2,1]},
 "ops":[{"op":"remove","faces":["bottom-*"]},
        {"op":"extrude","face":"top-1-0","by_m":4,"scale":0.6},
        {"op":"remove","faces":["side-x0-1-0"]},
        {"op":"crease","edges":"boundary","sharpness":"hard"}]}
```

Checks: (1) on a regular region the limit surface matches the existing bicubic evaluator to 1e-12; (2) limit positions at cage vertices match the closed-form Catmull-Clark limit mask; (3) normals from all faces meeting at an extraordinary vertex agree to 1e-9 radians; (4) five rounds of explicit subdivision converge to the Stam evaluation with error falling at least by half per round; (5) a closed cage yields a watertight panel set and an enclosed volume that converges under refinement; (6) curvature at extraordinary points is reported as flagged, never silently capped.

**Stage 3: form-found cage, export and layouts.** Run FDM on the cage's own network (general topology), so branching shells are form-found; export untrimmed bicubic patches to STEP; add geodesic and asymptotic frame layouts.

```json
{"kind":"cage","from":"canopy-a","formfind":{"supports":"boundary","rise_m":4,"load_kpa":1}}
{"layout":"geodesic","spacing_m":1.2}
{"format":"step"}
```

Checks: (1) STEP write, own-reader read, deviation zero at sampled points; (2) position gap at patch joints under 1e-9 m and normal angle under 1e-6 rad away from extraordinary points; (3) traced geodesics have geodesic-curvature residual under 1e-6 per metre; (4) asymptotic layouts are refused where Gaussian curvature is positive; (5) FDM equilibrium residual on the cage below 1e-9 kN; (6) an external reader (FreeCAD or Open CASCADE, development check only, not a product dependency) opens the STEP file.

## Sources

1. R. Southern, The force density method: a brief introduction. https://nccastaff.bournemouth.ac.uk/rsouthern/post/fdm/
2. compas_fd repository and licence. https://github.com/blockresearchgroup/compas_fd ; https://raw.githubusercontent.com/blockresearchgroup/compas_fd/main/LICENSE
3. compas_fd `fd_numpy` reference. https://blockresearchgroup.github.io/compas_fd/latest/api/generated/compas_fd.solvers.fd_numpy.html
4. COMPAS repository. https://github.com/compas-dev/compas
5. Schek 1974, CMAME 3:115–134. https://doi.org/10.1016/0045-7825(74)90045-0
6. Thrust Network Analysis, MIT. https://web.mit.edu/masonry/thrustNetwork/index.html
7. Dynamic relaxation. https://en.wikipedia.org/wiki/Dynamic_relaxation
8. Catmull–Clark subdivision surface. https://en.wikipedia.org/wiki/Catmull%E2%80%93Clark_subdivision_surface
9. J. Stam, Exact evaluation of subdivision surfaces. https://www.dgp.toronto.edu/~stam/reality/Research/SubdivEval/index.html
10. Loop subdivision surface. https://en.wikipedia.org/wiki/Loop_subdivision_surface
11. T-spline. https://en.wikipedia.org/wiki/T-spline
12. Minimal surface. https://en.wikipedia.org/wiki/Minimal_surface
13. openNURBS repository and licence. https://github.com/mcneel/opennurbs ; https://raw.githubusercontent.com/mcneel/opennurbs/8.x/LICENSE
14. ISO 10303-21. https://en.wikipedia.org/wiki/ISO_10303-21
15. STEP Tools, b_spline_surface_with_knots. https://downloads.steptools.com/docs/cislib/html/t_b_spline_surface_with_knots.html
16. IGES. https://en.wikipedia.org/wiki/IGES
17. Pottmann et al., Geodesic Patterns, 2010. https://www.geometrie.tuwien.ac.at/ig/publications/oldpub/2010/pattern10/pattern10.html
18. Liu et al., Conical meshes, 2006. https://www.geometrie.tuwien.ac.at/ig/publications/oldpub/2006/lhwyw_conical_06/lhwyw_conical_06.html
19. Schling, Wang, Hoyer, Pottmann, asymptotic-geodesic gridshells. https://www.geometrie.tuwien.ac.at/ig/publications/asymgeogridshell/asymgeogridshell.pdf
20. Masson and Monasse, global Chebyshev nets below 2π. https://core.ac.uk/download/48319518.pdf
21. Baek et al., Form finding in elastic gridshells, PNAS 2017. https://infoscience.epfl.ch/record/255924
22. CADCodeVerify and CADPrompt. https://arxiv.org/abs/2410.05340
23. Text-to-CadQuery. https://arxiv.org/abs/2505.06507
24. Text2CAD, NeurIPS 2024. https://arxiv.org/abs/2409.17106
25. Zoo, Introducing Text-to-CAD. https://zoo.dev/research/introducing-text-to-cad
26. LLM and Grasshopper via MCP, NeurIPS 2025 Creative AI. https://papers.neurips.cc/paper_files/paper/2025/file/245a7772c1c6725c1e439d7f789b48c2-Paper-Creative_AI_Track.pdf
27. I. Quilez, smooth minimum. https://iquilezles.org/articles/smin/
28. Shell membrane action and overhang limits, search summaries of https://eprints.whiterose.ac.uk/131270/1/IASS18_Tamplin_Iuorio.pdf and https://repository.tudelft.nl/file/File_ff35fb00-7cbe-4267-b1e5-6fc4fb205194

## Not verified

Recalled or seen only in search summaries:
- Schek 1974 as the general-network FDM paper [5].
- G1 multi-patch joints at irregular valence are the classic difficulty; trimmed faces are only approximately watertight; surface-surface intersection is the hardest kernel routine.
- Curvature at subdivision extraordinary points is generally unbounded or undefined.
- Smooth-minimum SDF blending and the loss of the exact distance property [27, page 404 on fetch]; contouring yields only a mesh.
- Uniform-q unloaded FDM approximates a minimal net; the 1/s sag scaling (derived, not sourced).
- Membrane action allows thin shells; pure-compression or pure-tension shells cannot overhang [28].
- STEP rational surfaces use a complex instance with `RATIONAL_B_SPLINE_SURFACE` [15]; IGES entity 128.
- Text2CAD details [24]; the Grasshopper/MCP precedents [26]; no published text-to-CAD work on organic buildings.
- Conical meshes discretise principal curvature lines and give planar quads [18]; failure near umbilics.
- Asymptotic lamellas need negative Gaussian curvature; the hybrid paper [19] (PDF too large to open).
- Chebyshev nets in elastic gridshells [21] and the 2π existence bound [20].

Author judgements (U): agent effort for multi-patch JSON and T-splines; cage faces as free framing cells; SDF as sketch input only; FDM as the best shell vocabulary; Cholesky sufficiency; overhangs need mixed-stress forms or edge members; STEP entity count; feasibility of an own-output STEP reader; import mattering less than export; the lessons drawn from LLM-CAD precedents; layouts needing exact second derivatives; every tolerance and check proposed in section 6.
