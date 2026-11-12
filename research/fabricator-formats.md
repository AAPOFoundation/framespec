# Fabricator formats and data for Framespec

Research note, 13 November 2026. Each claim carries a mark: **[V]** verified from a source opened for this note, **[R]** recalled and not re-checked, **[U]** unverified (search snippet only, or a source that could not be opened). Source numbers refer to the list at the end.

## Where Framespec stands

The export module writes `members.csv`, `panels.csv` and `types.csv`, an AutoCAD 2000 (AC1015) DXF with one closed `POLYLINE` outline per panel type on a layer named after the type, a `forming.csv` for doubly curved panels, SVG views and an HTML preview. Members carry a mark, role, section, shape, centreline length, radius and mass; panels carry a mark, type, kind, developed size, radius and area. The DXF has no fold, roll, hole, marking or coating-direction information, and no member output describes end cuts, bend axis or section orientation.

## 1. Steel exchange formats

**DSTV NC1.** The DSTV NC1 format is the German steel association's ASCII interface for saws, drills, punches and cutting lines; most fabrication CAD writes it, usually one file per part [V 1, 2]. Blocks include `ST` (header), `EN` (end), `BO` (holes), `AK`/`IK` (outer and inner contours), `SI` (hard stamp), `PU` and `KO` (marking) and `KA` (bending) [V 1, 3]. Profile codes include `RO` for round tube, `M` for rectangular tube and `B` for plate, and the four faces are `v`, `o`, `u` and `h` [V 1, 2]. The `KA` block describes a bend in a flat part by an axis, a radius and an angle on the unbent piece; nothing in the standard describes a member rolled to a radius along its length [V 2]. Tekla is reported not to write NC files for curved beams [U 1]. For Framespec, NC1 therefore fits the straight blank of each member: cut length, end cuts and holes, with the rolling instruction carried separately. It is easy to write by hand, because it is fixed-order text lines, but machine software interprets it differently [V 3; U on the Fabricator article].

A minimal NC1 for a rolled CHS or SHS member, in outline: a line holding `ST`; then one value per line in the fixed header order, which is order identifier, drawing identifier, phase, piece mark, steel grade, quantity, profile name, profile code (`RO` for CHS, `M` for SHS/RHS), length with saw length, profile height, flange width, flange thickness, web thickness, corner radius, mass per metre, paint surface per metre, then web and flange cut angles at start and end, then four free text lines [V 2]. The text lines are the natural place for "roll to R = … mm on centreline, arc … °, chord …", because no header field holds curvature. Holes would follow in a `BO` block; the file closes with `EN`. Comments start with `**` [V 2]. How a plain CHS maps onto the flange and web fields is not settled here [U].

**IFC 2x3 / IFC4.** Tekla 2025 imports and exports IFC2x3, IFC4 and IFC4.3 [V 5]. IFC can describe a member swept along an arc or a 3D curve (see section 4). Writing correct IFC by hand is moderate work: the schema is large, but a write-only subset is small.

**SDNF.** Tekla imports and exports SDNF (3D geometry, used where no direct link exists) [V 5]. Whether SDNF carries curved members was not confirmed [U].

**CIS/2.** Tekla lists CIS/2 LPM6 only per partner product; SDS/2 exports CIS/2 LPM6 manufacturing models [V 5]. Literature describes CIS/2 as the steel industry's product model and IFC as AISC's long-term direction [U 16, 17]. CIS/2 is a large EXPRESS schema and hard to write correctly without a library [R].

**STEP AP203/214/242.** Tekla imports and exports STEP and states that curved and polybeam profiles go to STEP or IGES with real arc and bend data for automated manufacturing [V 5]. A STEP solid is a boundary representation; writing valid B-rep topology by hand is hard [R].

**DXF plus cutting lists.** DXF and DWG are supported by every package; Tekla describes DXF as limited [V 5]. A part drawing plus a CSV cutting list is what small shops quote from [R].

**KISS and MIS XML.** FabTrol KISS and MIS XML carry material lists and status, not geometry [V 5].

## 2. Briefing a bender-roller

The Steel Tube Institute's guidance says to state whether the radius is to the centreline (usual for round tube) or to the outside face (often used for SHS/RHS), and to agree it with the bender [V 6]. For rectangular sections state the axis: about the strong axis is the hard way, about the weak axis the easy way, and the two distort differently [V 6, 7]. Order over-length stock for gripping at each end, from about 300 mm on small sections to about 1.8 m on large ones (converted from feet) [V 6]. Put splices in straight runs [V 7]. Specify distortion limits in the contract: about 1–2 % of the flat for rectangular HSS, about 5–8 % ovality for round HSS, and a fixed ±12 mm allowance for architecturally exposed steel [V 7]. Wall thickness may need to exceed what the structure needs [V 7]. Bender capability varies, so the bender should be consulted early [V 6, 7].

Minimum radii: none of the opened sources gives a free rule of thumb. Example radii are in AISC Design Guide 33 Table 3-2; minimum radii for cold-rolled square and rectangular HSS are in CIDECT Report 11C-88-14-E (Kennedy 1988) and in Packer and Henderson's tables [V 6, 7]. Trade charts such as Kubes Steel list maximum sizes, not minimum radii [V 8]. Design Guide 33 is sold by AISC and is reported free to members [U 18]; the Packer and Henderson book is paid [R]; whether the CIDECT report is free was not checked [U]. No Australian Steel Institute bending guide was found [U].

Framespec's data model should therefore hold per curved member: radius with its reference (centreline), plane of curvature, the face on the inside of the bend for SHS/RHS, bend axis label (easy/hard), arc angle, developed centreline length, chord and rise, end-cut angles in that plane, a distortion tolerance class, and a flag that tangent and grip allowances are the fabricator's.

## 3. Cladding fabricators

Framespec's cladding is solid sheet (placeholder 5005, 3 mm). A sheet or facade fabricator needs [R unless marked]:

- one DXF per panel type at 1:1 in mm, with closed outlines and separate layers per operation, for example `CUT`, `DRILL`, `FOLD-UP`, `FOLD-DOWN` or V-groove, `ROLL-AXIS`, `MARK` and `TEXT`; shops ask for this separation, but no standard layer naming exists [U 19];
- the roll direction and radius drawn on the pattern for single-curvature panels;
- a coating or grain direction arrow, since metallic and textured finishes are directional and panels are installed with arrows aligned [U 20, 21];
- a schedule mapping each unique installation mark to its type, sheet, alloy and temper, thickness, finish code and colour batch, quantity and fixing set-out;
- fixing holes and sub-frame set-out relative to the panel datum;
- optionally a nest of patterns onto stock sheets, though most shops nest themselves.

Common formats are DXF (often R12 or 2000), DWG, PDF shop drawings and a CSV or XLSX schedule [R].

## 4. IFC for a curved frame and panels

Smallest useful IFC4 file [R unless marked]: an ISO 10303-21 header naming `IFC4`; `IfcProject` with `IfcUnitAssignment` (millimetre, radian or degree, declared explicitly); one `IfcGeometricRepresentationContext`; `IfcSite`, `IfcBuilding` and `IfcBuildingStorey` joined by `IfcRelAggregates`; `IfcMember` or `IfcBeam` for steel and `IfcPlate` for panels, each with `IfcLocalPlacement`, `IfcProductDefinitionShape` and a `Body` `IfcShapeRepresentation`; `IfcRelContainedInSpatialStructure`; `IfcMaterial` with `IfcRelAssociatesMaterial`; and the piece mark in `Tag`. Geometry options:

- straight member: `IfcExtrudedAreaSolid` of `IfcCircleHollowProfileDef` or `IfcRectangleHollowProfileDef`;
- arc member: `IfcRevolvedAreaSolid`, the profile revolved about an axis at the rolling radius, which matches a rolled member exactly; it was recommended on the buildingSMART forum as more reliable than a swept disk on a trimmed circle [V 10];
- CHS on any curve: `IfcSweptDiskSolid` with an inner radius; viewers mishandled trimmed-circle directrices and parameter units until 2020 fixes in several viewers and IfcOpenShell [V 10];
- free 3D member: a swept disk along an `IfcPolyline`, or a fixed-reference swept area for SHS [R];
- curved panel: a thin `IfcRevolvedAreaSolid` for cylinders, `IfcTriangulatedFaceSet` otherwise [R].

Which model view (Reference View or Design Transfer View) admits revolved and swept solids was not confirmed [U]. Writing the text directly with no dependency is practical for this subset; the traps are the 22-character compressed GlobalId (derive it from a hash to keep output deterministic), entity numbering, units and angle conventions [R].

Scripted checks: `python -m ifcopenshell.validate` checks types, cardinality and optionally EXPRESS rules [U 22]; the buildingSMART Validation Service checks syntax, schema and normative rules for IFC2X3, IFC4 and IFC4X3_ADD2, needs an account and takes files up to 256 MB [V 9]; its rules (`ifc-gherkin-rules`) and the service code are open source and can run locally [U 23]. IfcOpenShell is not installed on this machine, so the judge would need it as a judge-only dependency.

## 5. Free Australian section data

- Australian Tube Mills, *Design Capacity Tables for Structural Steel Hollow Sections*, third issue, August 2013: Part 3 holds section properties for CHS, SHS and RHS to AS/NZS 1163 [V 12]. The edition predates AS/NZS 1163:2016 [U].
- Austube Mills product availability guide, effective 7 July 2014, listing CHS, SHS and RHS [V 13].
- Orrcon manufactured-range catalogue (government record copy), SHS and RHS to AS/NZS 1163 with mass per metre [V 14]; Orrcon Broadspec pipe catalogue for CHS to AS/NZS 1163 [V 15].
- InfraBuild (formerly Liberty) *Hot Rolled and Structural Steel Products*, ninth edition (2019): UB, UC, PFC, bearing piles and angles to AS/NZS 3679.1 [V 11].

These are manufacturer publications; check each value against the current catalogue before setting `verified: true`.

## 6. Recommended export order and checks

1. **Fabrication schedule v2 (CSV).** Add grade, standard, radius reference, curvature plane, inside face, arc angle, chord, rise, end-cut angles, splice marks, finish, and panel finish and batch fields. *Check:* parse with an independent CSV reader; recompute length, radius, arc angle and chord from `start/mid/end`, and mass from catalogue dimensions; compare at 1 mm and 0.1 %.
2. **Panel DXF v2.** Operation layers, roll-axis lines, coating arrow, fixing holes, mark text, R12 or AC1015. *Check:* parse with a judge-side DXF reader (ezdxf with `audit()`), assert closed outlines, area and bounding box against the schedule, every layer in the allowed set, and pattern within sheet size.
3. **Bending brief** per curved member type (CSV plus an SVG sheet). *Check:* re-measure from 3D geometry; radius against the profile minimum; reference stated on every row.
4. **DSTV NC1** per member blank. *Check:* round-trip through an independent parser (for example DSTV.Net [U 24] or a judge parser written from the standard), header field count and order, length against schedule, and `EN` present.
5. **IFC4.** *Check:* ifcopenshell.validate with rules, local gherkin rules, element count and marks against the schedule, IfcOpenShell solid volume times density against `mass_kg`.
6. STEP AP242 and CIS/2 only if a named fabricator asks, and then through a library.

## Sources

1. Tekla Structures 2026, DSTV file description — https://help.trimble.com/doc/tekla-structures/2026/int_nc_dstv_file_description
2. DSTV, Standard Description for Steel Structure Pieces for the Numerical Controls, 7th ed. 1998, English translation — https://www.slideshare.net/slideshow/nc-dstvinterface/55670472
3. Kinetic Primecut, DSTV file format — https://kineticusa.com/PrimecutHelp/dstv_file_format.html
4. Bentley ProStructures, NC Header-ST tab — https://docs.bentley.com/LiveContent/web/ProStructures%20Help-v9/en/GUID-5053A33C-68D1-4B96-BD90-44F3C9E3E036.html
5. Tekla Structures 2025, data exchange formats — https://help.trimble.com/doc/tekla-structures/2025/int_compatible_software
6. Steel Tube Institute, Bending of Hollow Structural Sections — https://steeltubeinstitute.org/resources/hss-bending-hollow-structural-sections/
7. Steel Tube Institute, Minimizing Distortion in Curved HSS Members — https://steeltubeinstitute.org/resources/dont-get-bent-out-of-shape-minimizing-distortion-in-curved-hss-members/
8. Kubes Steel, Rolling and Bending Quick Reference Chart — https://kubesteel.com/rolling-bending-quick-reference-chart/
9. buildingSMART Validation Service, user guide — https://buildingsmart.github.io/validate/user/index.html
10. buildingSMART forum, IfcSweptDiskSolid display thread — https://forums.buildingsmart.org/t/ifcsweptdisksolid-is-not-displayed-correctly-in-any-of-the-viewers-i-tried/2915
11. InfraBuild/Liberty, Hot Rolled and Structural Steel Products, 9th ed. — https://www.infrabuild.com/wp-content/uploads/sites/8/2022/02/Hot20Rolled20Cat_Edition9_2019.pdf
12. Australian Tube Mills, Design Capacity Tables for Structural Steel Hollow Sections, Aug 2013 — https://www.steel.org.au/getattachment/736e5877-5a2c-4eee-aeb8-2d127dc8700b/atm_dct_sshs_aug13_.pdf
13. Austube Mills product availability guide, July 2014 — https://www.industry.gov.au/sites/default/files/adc/public-record/023-verification_report-australian_industry-austube_mills_pty_ltd-attachment_gen_6.pdf
14. Orrcon manufactured range catalogue — https://www.industry.gov.au/sites/default/files/adc/public-record/ex0093_-_attachment_1_-_product_catalogue_-_manufactured_range.pdf
15. Orrcon Broadspec pipe catalogue — https://orrcon-static-assets.s3.ap-southeast-2.amazonaws.com/s3fs-public/2020-01/2016-broadspec-pipe-brochure-1-min.pdf
16. NIST, CIS/2 to IFC translation (not opened) — https://www.nist.gov/node/677411
17. AISC interoperability strategy (not opened) — https://bdcnetwork.com/aisc-develops-new-interoperability-strategy-move-construction-industry-forward
18. AISC Design Guide 33 (403 on fetch) — https://www.aisc.org/products/publication/design-guide/design-guide-33-curved-member-design/
19. Alucobond routing and folding (not opened) — https://alucobond.com.sg/products/alucobond/processing/routing-folding/
20. Alupanel Fabrication Manual 2020 (not opened) — https://www.perspex.co.uk/Perspex/media/General/technical-library/PDFs/Alupanel-EN-Fabrication-Manual-2020b.pdf
21. Prefa, laying direction (not opened) — https://ie.prefa.com/extranet/installation-guidelines/facade/prefabond/processing-and-installation/laying-direction/
22. OSArch forum, IfcOpenShell validate (not opened) — https://community.osarch.org/discussion/1126/
23. buildingSMART validate repository (not opened) — https://github.com/buildingSMART/validate
24. DSTV.Net package (not opened) — https://feed.nuget.org/packages/DSTV.Net

## Not verified

- Tekla does not create NC files for curved beams (search snippet attributed to Tekla; the opened 2026 page does not say it).
- Machines interpret DSTV files differently (Fabricator article returned 403); the opened Kinetic page shows only partial block support.
- How a CHS maps onto the DSTV flange and web header fields.
- Whether SDNF carries curved members; CIS/2 status and its difficulty to write.
- Difficulty of writing STEP B-rep by hand; DXF plus cutting list as the small-shop norm.
- Design Guide 33 price and member access; Packer and Henderson being paid; whether the CIDECT report is free; absence of an ASI bending guide.
- All cladding claims in section 3: layer separation practice, directional coatings, schedule fields, common formats.
- The IFC entity list for a minimal file, swept-disk on polyline, curved panel geometry, GlobalId and unit traps, and which MVD admits revolved or swept solids.
- The `ifcopenshell.validate` command and flags; that `ifc-gherkin-rules` and the validation service run locally.
- The August 2013 Austube tables predating AS/NZS 1163:2016.
- DSTV.Net as a usable independent parser.
