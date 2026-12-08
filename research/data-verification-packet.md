# Framespec Data Verification & Engineer Sign-Off Packet

Generated 2026-11-28 via `gpt-5.4` live web search + `gpt-5.5` (high reasoning) strict engineering critic pass over all 123 `"verified": false` entries in `data/`.

> [!IMPORTANT]
> All `data/*.json` entries remain `"verified": false` until a licensed structural engineer / fabricator explicitly signs off `checked_by` and `checked_on`.

---

## Core Structural & Cladding Limits (data/limits.json + conventional-2026.json roll/cladding)

## Audit outcome

**Status: NOT SIGNED OFF.**  
All entries remain **`verified: false`** pending review by a licensed human engineer with access to the relevant Standards and project/shop documentation.

Key downgrades:

- Supplier PDFs/catalogues are **not equivalent to Australian Standards**.
- Paywalled Standard references without clause text are **not verified**.
- Several draft “primary-source-ready” classifications are too strong.
- `CHS = 8D`, `I = 20D`, economy thresholds, and cladding tolerances are unsupported placeholders.
- `roof_live_kpa = 0.25` is only a conditional/minimum-case shorthand, not a universal AS/NZS 1170.1 value.
- `rationalise.strain.cold-bent = 0.002` is inconsistent with AA5005-H34 `σ0.2 / E = 105–115 / 69000 = 0.00152–0.00167`.

---

## Markdown sign-off table

| Path | Raw / draft value check | Evidence audit / downgrade | Dimensional & formula check | Required action | Verified |
|---|---:|---|---|---|---|
| `data/limits.json :: steel.e_mpa` | Draft `200000 MPa` matches raw `200000`. | AS 4100 reference is paywalled and clause not quoted. Draft URL appears to point to AS 4100-1990 while title says 2020. AusTube is secondary. | `200 GPa = 200000 MPa` OK. | Keep as unverified design assumption until licensed AS 4100 clause check. | **false** |
| `data/limits.json :: cladding.density_kg_m3` | Draft `2700 kg/m³` matches raw `2700`. | Edcon quote supports exact value. Capral SDS is not in raw packet. Downgrade from “primary-source-ready” to supplier/material datasheet evidence. | `2.70 g/cm³ = 2700 kg/m³` OK. | Retain as unverified material property pending material/spec sign-off. | **false** |
| `data/limits.json :: prelim.roof_live_kpa` | Draft `0.25 kPa` matches raw `0.25`. | Raw source is Metalcraft/NZS secondary report, not AS/NZS 1170.1 clause. Standard reference is not directly verified. | If AS/NZS tributary formula `1.8/A + 0.12` applies, it equals `0.25` only at about `A = 13.85 m²`; smaller areas give higher values. | Do not use universally. Require AS/NZS 1170.1 project-specific check. | **false** |
| `data/limits.json :: prelim.deflection_span_ratio` | Draft `250` matches raw `250`. | AS/NZS 1170.0 Appendix C not quoted. AusTube is secondary. Suggested serviceability limits are context-specific. | Dimensionless ratio. Deflection limit means `L/250`. | Keep only as unverified default/serviceability assumption. | **false** |
| `data/limits.json :: prelim.capacity_factor` | Draft `0.9` matches raw `0.9`. | AusTube quote supports use of `φ = 0.9` for a cited AS 4100 table case, but it is secondary and case-specific. | Dimensionless factor OK. Not universal across all AS 4100 limit states. | Use only where licensed AS 4100 Table 3.4 confirms governing `φ = 0.9`. | **false** |
| `data/limits.json :: economy.steel_good_kg_m2` | Draft `20 kg/m²` matches raw `20`. | No source. Design/shop assumption only. | Units OK. No engineering threshold established. | Shop/owner confirmation required. | **false** |
| `data/limits.json :: economy.steel_bad_kg_m2` | Draft `40 kg/m²` matches raw `40`. | No source. Design/shop assumption only. | Units OK. No engineering threshold established. | Shop/owner confirmation required. | **false** |
| `conventional-2026.json :: limits.roll.min_radius_per_depth.SHS` | Draft `10D` matches raw `10`. | AusTube / OneSteel manufacturer guidance supports exact conditional wording. Not an Australian Standard limit. | `10 × depth in plane of bending`, centreline radius. Do not confuse with AS/NZS 1163 RHS/SHS external corner radii. | Keep only as conditional manufacturer guidance: profiled 3-roll setup, stiffness reduction caveat. | **false** |
| `conventional-2026.json :: limits.roll.min_radius_per_depth.RHS` | Draft `10D` matches raw `10`. | AusTube manufacturer guidance supports exact conditional wording. Not universal. | `10 × depth in plane of bending`, centreline radius. AS/NZS 1163 corner-radius rules are unrelated. | Keep only as conditional manufacturer guidance. | **false** |
| `conventional-2026.json :: limits.roll.min_radius_per_depth.CHS` | Draft `8D` matches raw `8`. | No raw source establishes `8D`. Draft replacement values are not in raw evidence and mix draw/press bending with roll curving. | For CHS, `D` would normally be outside diameter, but `8D` is unsupported. | Remove or replace with process-specific, supplier-confirmed CHS rules. | **false** |
| `conventional-2026.json :: limits.roll.min_radius_per_depth.I` | Draft `20D` matches raw `20`. | No source. Depends on section, axis, flange/web orientation, machine and distortion limits. | Dimensionless multiplier OK, but engineering basis absent. | Shop/fabricator confirmation required. | **false** |
| `conventional-2026.json :: limits.roll.stock_length_m` | Draft `12 m` matches raw `12`. | Raw source is Orrcon PDF with `12000 mm` catalogue column. Draft cites different Orrcon/Capral sources. Evidence supports common catalogue availability, not universal stock length. | `12000 mm = 12 m` OK. | Use as nominal default only with section/supplier override. | **false** |
| `conventional-2026.json :: limits.cladding.edge_allowance_m` | Draft `0.02 m` matches raw `0.02`. | No source establishes universal 20 mm edge allowance. | `0.02 m = 20 mm` OK. Depends on fold/fixing/system. | Replace with project/shop-specific allowance. | **false** |
| `conventional-2026.json :: limits.cladding.surface_tolerance_m` | Draft `0.005 m` matches raw `0.005`. | No source establishes universal 5 mm surface tolerance. | `0.005 m = 5 mm` OK. Scope undefined. | Replace with façade/specification tolerance. | **false** |
| `conventional-2026.json :: limits.cladding.support_tolerance_m` | Draft `0.05 m` matches raw `0.05`. | No source. Appears to be placeholder. | `0.05 m = 50 mm`; too coarse as a universal cladding support tolerance. | Remove universal value; replace with project erection/façade tolerance. | **false** |
| `data/limits.json :: steel.density_kg_m3` | Raw has `7850 kg/m³`; omitted from draft. | Source is owner brief only. Raw flag says verified by owner, not CPEng/Standard verification. | Typical steel density value dimensionally OK, but not independently audited here. | If included in packet, obtain standard/material-source basis or engineer acceptance. | **false for this audit** |
| `conventional-2026.json :: rationalise.strain.cold-bent` | Raw has `0.002`; omitted from draft but formula-relevant. | Source says placeholder, no fabricator confirmed. | For AA5005-H34: `105–115 MPa / 69000 MPa = 0.00152–0.00167`; stored `0.002` implies about `138 MPa`. | Revise material/temper basis or lower strain limit for AA5005-H34. | **false** |

---

### Specific formula / standards consistency notes

- **AS/NZS 1163 RHS/SHS external corner radii**:  
  External section corner radii are approximately:
  - `2.0t` for `t ≤ 3 mm`
  - `2.5t` for `3 < t ≤ 6 mm`
  - `3.0t` for `t > 6 mm`  
  These are **cross-section geometry radii**, not member roll-curving radii. They must not be used to justify `10D` rolling limits.

- **AS 4100 steel modulus and capacity factor**:  
  `E = 200000 MPa` and `φ = 0.9` are familiar Australian steel design values, but the packet still needs licensed clause/table verification. `φ = 0.9` is not universal.

- **AA5005-H34 strain**:  
  `0.002` is not justified for AA5005-H34 if the intended proof stress is `105–115 MPa`. Correct elastic yield strain range is about `0.00152–0.00167`.

---

```json
{
  "group": "limits-and-profiles-core",
  "audit_status": "not_signed_off",
  "human_engineer_signoff_required": true,
  "overall_verified": false,
  "instruction_applied": "All audited entries are retained as verified:false pending human engineer sign-off.",
  "entries": [
    {
      "path": "data/limits.json :: steel.e_mpa",
      "raw_value": 200000,
      "raw_units": "MPa",
      "draft_value": "200000 MPa",
      "matches_raw": true,
      "auditor_classification": "standard-paywalled-unchecked",
      "citation_audit": "AS 4100 citation lacks quoted clause text; draft URL appears inconsistent with cited 2020 edition; AusTube source is secondary.",
      "dimensional_formula_check": "200 GPa = 200000 MPa; dimensionally consistent.",
      "required_action": "Check licensed AS 4100 clause/table and obtain engineer sign-off.",
      "recommended_value": 200000,
      "recommended_units": "MPa",
      "verified": false
    },
    {
      "path": "data/limits.json :: cladding.density_kg_m3",
      "raw_value": 2700,
      "raw_units": "kg/m3",
      "draft_value": "2700 kg/m3",
      "matches_raw": true,
      "auditor_classification": "supplier-material-datasheet-exact",
      "citation_audit": "Edcon supplier sheet supports exact value. Capral SDS citation is not present in raw repo evidence. Downgraded from primary-source-ready because this is not an Australian Standard citation.",
      "dimensional_formula_check": "2.70 g/cm3 converts to 2700 kg/m3; dimensionally consistent.",
      "required_action": "Retain only as unverified material property pending material specification or engineer acceptance.",
      "recommended_value": 2700,
      "recommended_units": "kg/m3",
      "verified": false
    },
    {
      "path": "data/limits.json :: prelim.roof_live_kpa",
      "raw_value": 0.25,
      "raw_units": "kPa",
      "draft_value": "0.25 kPa",
      "matches_raw": true,
      "auditor_classification": "secondary-report-only-standard-unchecked",
      "citation_audit": "Raw source is a Metalcraft/NZS secondary report. AS/NZS 1170.1 clause text is not quoted or verified.",
      "dimensional_formula_check": "0.25 kPa is dimensionally valid but not universal. If q = 1.8/A + 0.12 applies, q = 0.25 at A approximately 13.85 m2 and is higher for smaller tributary areas.",
      "required_action": "Use only where licensed AS/NZS 1170.1 check confirms this roof category, access condition and tributary area.",
      "recommended_value": "0.25 kPa only as conditional minimum-case value",
      "verified": false
    },
    {
      "path": "data/limits.json :: prelim.deflection_span_ratio",
      "raw_value": 250,
      "raw_units": "dimensionless span ratio",
      "draft_value": "250",
      "matches_raw": true,
      "auditor_classification": "standard-reference-unchecked-secondary-support",
      "citation_audit": "AS/NZS 1170.0 Appendix C is referenced but not quoted. AusTube design table is secondary and does not establish universal applicability.",
      "dimensional_formula_check": "Span ratio is dimensionless; deflection limit would be L/250.",
      "required_action": "Confirm applicable serviceability criterion in licensed Standard or project specification.",
      "recommended_value": 250,
      "verified": false
    },
    {
      "path": "data/limits.json :: prelim.capacity_factor",
      "raw_value": 0.9,
      "raw_units": "dimensionless",
      "draft_value": "0.9",
      "matches_raw": true,
      "auditor_classification": "secondary-source-case-specific-standard-unchecked",
      "citation_audit": "AusTube quote supports a case where AS 4100 Table 3.4 gives 0.9, but it is secondary and not universal.",
      "dimensional_formula_check": "Dimensionless factor is numerically consistent. Applicability varies by AS 4100 limit state.",
      "required_action": "Confirm governing limit state and capacity factor in licensed AS 4100 Table 3.4.",
      "recommended_value": "0.9 only for confirmed applicable AS 4100 cases",
      "verified": false
    },
    {
      "path": "data/limits.json :: economy.steel_good_kg_m2",
      "raw_value": 20,
      "raw_units": "kg/m2",
      "draft_value": "20 kg/m2",
      "matches_raw": true,
      "auditor_classification": "unsupported-shop-assumption",
      "citation_audit": "No source in raw packet establishes this as a recognised economy threshold.",
      "dimensional_formula_check": "Units are consistent; threshold basis is absent.",
      "required_action": "Obtain owner/shop benchmark or remove as verified limit.",
      "recommended_value": null,
      "verified": false
    },
    {
      "path": "data/limits.json :: economy.steel_bad_kg_m2",
      "raw_value": 40,
      "raw_units": "kg/m2",
      "draft_value": "40 kg/m2",
      "matches_raw": true,
      "auditor_classification": "unsupported-shop-assumption",
      "citation_audit": "No source in raw packet establishes this as a recognised uneconomic threshold.",
      "dimensional_formula_check": "Units are consistent; threshold basis is absent.",
      "required_action": "Obtain owner/shop benchmark or

---

## Cladding Rationalisation & Robotic Forming Limits (conventional-2026.json & robotic-forming.json & sources-mirrored.json)

## Audit determination

**CPEng / standards audit sign-off: NOT GRANTED.**  
All reviewed items must remain `"verified": false` until a responsible engineer checks the original standards/manufacturer documents and signs the engineering assumptions.

Key downgrades:

- **Unofficial standard mirrors, search extracts, catalogue pages and secondary implementation notes are not acceptable primary evidence** for a standards value.
- **AA5005-H34 cold-bent strain value `0.002` is not formula-consistent** with 105–115 MPa proof/yield strength and `E = 69,000 MPa`; expected elastic yield strain is about **0.00152–0.00167**.
- **Machina 3.7 m length is a plausible vendor-catalogue value**, but the source is not mirrored for that JSON path.
- **Machina 1.5 m depth does not verify the stored `0.6 m`**; it only shows the stored value is a conservative/internal placeholder unless the field is intended to represent vendor maximum capability.
- **TRUMPF 4000 × 2000 mm values may support 4.0 × 2.0 m**, but the raw repo still records these as placeholders and the draft relies on search-extract style evidence.
- **Wall angle, robotic strain, moulded strain, mould-fit, divergence and kink-angle values remain project/process assumptions**, not standards-backed values.

---

## Clean sign-off table

| # | JSON entry | Raw value check | Evidence / citation audit | Formula / dimensional audit | Required action | Verified |
|---:|---|---:|---|---|---|---|
| 1 | `robotic-forming.json :: rationalise.strain.cold-bent.value` / F097 | `0.002` matches raw | Capral is useful supplier evidence for AA5005-H34, but does **not** support `0.002`; Eurocode mirror is not primary | `105–115 / 69000 = 0.00152–0.00167`; stored `0.002` implies about 138 MPa | Revise or parameterise after engineer confirmation; candidate lower value about `0.0015` | false |
| 2 | `rationalise.strain.moulded.value` / F098 | `0.05` matches raw | Elongation citation may support 5% material elongation, not a press forming design limit | `5% = 0.05` numerically consistent only as tensile elongation | Treat as process/shop assumption; engineer sign-off required | false |
| 3 | `rationalise.strain.robotic.value` / F099 | `0.1` matches raw | Machina page does not state allowable strain; thesis/general ISF sources do not verify AA5005 value | `0.10` is 10%, exceeding cited AA5005-H34 5% uniaxial elongation; ISF may exceed tensile limits but not automatically | Shop trials / forming-limit data required | false |
| 4 | `rationalise.wall_angle_deg.value` / F115 | `60` matches raw | Aalto/IMEKO-style sources are not direct AA5005/Machina validation | If using draft sine law `t1 = t0 sin θ`, `θ = 60°` gives `t1/t0 = 0.866`, i.e. 13.4% thinning, not obviously consistent with `0.10` strain limit | Keep only as placeholder pending process-specific validation | false |
| 5 | `rationalise.envelope.robotic.length_m` | `3.7` matches raw; **missing from sources-mirrored.json** | Machina vendor page is plausible primary vendor evidence for max length | `12 ft × 0.3048 = 3.6576 m`, rounded to `3.7 m` | Keep as candidate vendor limit; add mirrored source record and engineer review | false |
| 6 | `rationalise.envelope.robotic.depth_m` / F113 | `0.6` matches raw | Machina `1.5 m` depth does **not** establish stored `0.6 m` | `5 ft × 0.3048 = 1.524 m`, rounded to `1.5 m`; stored `0.6 m` is a lower internal limit | Do not automatically change unless field means vendor maximum; clarify intent | false |
| 7 | `rationalise.envelope.robotic.width_m` / F112 | `1.8` matches raw | No cited Machina primary width value | No dimensional support found | Shop/vendor confirmation required | false |
| 8 | `rationalise.envelope.robotic.allowance_m` / F114 | `0.05` matches raw | No primary clamp/edge allowance source | `0.05 m = 50 mm`; dimension valid but unsourced | Shop/process assumption only | false |
| 9 | `rationalise.envelope.flat.length_m` / F100 | `4.0` matches raw | TRUMPF manufacturer source may support, but draft relies on search extract; raw still says placeholder | `4000 mm = 4.0 m` | Keep pending direct primary extraction and shop applicability review | false |
| 10 | `rationalise.envelope.flat.width_m` / F101 | `2.0` matches raw | Same TRUMPF source issue | `2000 mm = 2.0 m` | Keep pending direct primary extraction and shop applicability review | false |
| 11 | `rationalise.envelope.flat.depth_m` / F102 | `0.05` matches raw | TRUMPF sheet format does not verify flat-bed “depth” abstraction | `0.05 m = 50 mm`; dimensional only, not source-backed | Internal abstraction; engineer sign-off required | false |
| 12 | `rationalise.envelope.moulded.length_m` / F108 | `4.0` matches raw | No primary stretch-press source secured | Dimension valid only | Shop/press confirmation required | false |
| 13 | `rationalise.envelope.moulded.width_m` / F109 | `2.0` matches raw | No primary stretch-press source secured | Dimension valid only | Shop/press confirmation required | false |
| 14 | `rationalise.envelope.moulded.depth_m` / F110 | `0.6` matches raw | No primary stretch-press source secured | Dimension valid only | Shop/press confirmation required | false |
| 15 | `rationalise.envelope.moulded.allowance_m` / F111 | `0.15` matches raw | No primary gripper allowance source | `0.15 m = 150 mm`; dimension valid only | Shop/tooling assumption | false |
| 16 | `rationalise.kink_deg` / F095 | `3` matches raw | Eigensatz supports kink-angle concept/examples, not universal 3° metal limit | Numeric value not derived from cited source | Project convention; engineer sign-off only | false |
| 17 | `rationalise.divergence_m` / F096 | `0.006` matches raw | Eigensatz 6 mm example is not a metal fabrication tolerance standard | `6 mm = 0.006 m` | Project placeholder; engineer sign-off only | false |
| 18 | `rationalise.mould_fit_m` / F094 | `0.003` matches raw | No direct source; derivative of divergence placeholder | `0.006 / 2 = 0.003 m`; internally consistent only | Internal rule; engineer sign-off only | false |
| 19 | `judge/thresholds.json :: frame.node_min_angle_deg` / F116 | `30` appears only in `sources-mirrored.json`; raw thresholds file not supplied | Official EN catalogue page does not state the value; mirrored/secondary sources downgraded | 30° is plausible Eurocode hollow-section joint validity value, but not verified from licensed primary text | Licensed standard check required before sign-off | false |

---

## Coverage defects found

1. **`data/profiles/conventional-2026.json` was not supplied**, despite being part of the stated packet scope. Only mirrored entries F061–F079 were available, so the live conventional file cannot be audited.
2. Draft research omits several raw/mirrored robotic entries, including:
   - `rationalise.min_family.value` / F093
   - `rationalise.envelope.flat.allowance_m.value` / F103
   - `rationalise.envelope.cold-bent.*` / F104–F107
   - `rationalise.mould_margin_share.value` in raw profile
   - `limits.roll.*`, `limits.cladding.*`, and `limits.roll.stock_length_m`
3. `rationalise.envelope.robotic.length_m` exists in `robotic-forming.json` but has **no corresponding entry in `sources-mirrored.json`**, despite `verified: false`.
4. No AS/NZS 1163 RHS/SHS corner-radius entries or AS 4100 `E = 200,000 MPa`, `phi = 0.9` entries are present in the supplied raw snippets, so those checks cannot be certified from this packet.

---

```json
{
  "audit_group": "rationalise-and-robotic",
  "audit_result": "not_signed_off",
  "all_verified_flags_must_remain_false": true,
  "auditor_position": "The draft packet is not suitable for CPEng or standards sign-off. Several values are placeholders, process assumptions, unsupported by primary evidence, or formula-inconsistent.",
  "global_findings": [
    {
      "id": "G1",
      "severity": "major",
      "finding": "Unofficial mirrored standards, search-result extracts, catalogue landing pages and secondary implementation notes are not acceptable primary evidence for standards-controlled values."
    },
    {
      "id": "G2",
      "severity": "major",
      "finding": "AA5005-H34 cold-bent elastic strain value 0.002 is inconsistent with cited yield/proof strength range and E = 69000 MPa."
    },
    {
      "id": "G3",
      "severity": "major",
      "finding": "Several process limits are stored as numeric limits but are only shop/process placeholders. They require fabricator data, forming trials or engineer approval."
    },
    {
      "id": "G4",
      "severity": "moderate",
      "finding": "Vendor capability maximums, where available, do not automatically define project design limits or conservative internal envelopes."
    }
  ],
  "entries": [
    {
      "path": "data/profiles/robotic-forming.json::rationalise.strain.cold-bent.value",
      "mirror_id": "F097",
      "draft_stored_value": 0.002,
      "raw_stored_value": 0.002,
      "raw_value_match": true,
      "auditor_classification": "discrepancy_requires_change",
      "citation_disposition": "Downgraded. Capral supplier data supports lower AA5005-H34 proof/yield strength but not stored 0.002. Eurocode online mirror is not accepted as primary standards evidence.",
      "dimensional_formula_check": "105-115 MPa / 69000 MPa = 0.00152-0.00167. Stored 0.002 implies approximately 138 MPa at E = 69000 MPa.",
      "recommended_action": "revise_or_parameterise_after_engineer_confirmation",
      "recommended_value": 0.0015,
      "recommended_range": [
        0.00152,
        0.00167
      ],
      "verified": false
    },
    {
      "path": "data/profiles/robotic-forming.json::rationalise.strain.moulded.value",
      "mirror_id": "F098",
      "draft_stored_value": 0.05,
      "raw_stored_value": 0.05,
      "raw_value_match": true,
      "auditor_classification": "shop_specific_assumption",
      "citation_disposition": "Downgraded. Material elongation evidence does not establish stretch-forming design allowability.",
      "dimensional_formula_check": "5 percent elongation equals 0.05 strain numerically, but that is not the same as a general forming process limit.",
      "recommended_action": "engineer_signoff_only",
      "recommended_value": null,
      "verified": false
    },
    {
      "path": "data/profiles/robotic-forming.json::rationalise.strain.robotic.value",
      "mirror_id": "F099",
      "draft_stored_value": 0.1,
      "raw_stored_value": 0.1,
      "raw_value_match": true,
      "auditor_classification": "shop_specific_assumption",
      "citation_disposition": "Downgraded. Machina source gives size/depth/thickness capability, not allowable strain. Academic ISF sources are not direct AA5005-H34/Machina allowables.",
      "dimensional_formula_check": "0.10 is 10 percent. It exceeds the cited AA5005-H34 5 percent uniaxial elongation, although incremental forming may exceed uniaxial limits with supporting tests.",
      "recommended_action": "shop_confirmation_and_forming_trial_data_required",
      "recommended_value": null,
      "verified": false
    },
    {
      "path": "data/profiles/robotic-forming.json::rationalise.wall_angle_deg.value",
      "mirror_id": "F115",
      "draft_stored_value": 60,
      "raw_stored_value": 60,
      "raw_value_match": true,
      "auditor_classification": "shop_specific_assumption",
      "citation_disposition": "Downgraded. Sources do not validate 60 degrees for AA5005-H34 or Machina RoboForming.",
      "dimensional_formula_check": "Using the draft sine-law form t1 = t0 sin(theta), theta = 60 degrees gives t1/t0 = 0.866, 13.4 percent engineering thinning and 0.144 true thickness strain. This is not clearly consistent with a separate 0.10 strain limit.",
      "recommended_action": "engineer_or_fabricator_validation_required",
      "recommended_value": null,
      "verified": false
    },
    {
      "path": "data/profiles/robotic-forming.json::rationalise.envelope.robotic.length_m",
      "mirror_id": null,
      "mirror_status": "missing_from_sources_mirrored",
      "draft_stored_value": 3.7,
      "raw_stored_value": 3.7,
      "raw_value_match": true,
      "auditor_classification": "candidate_vendor_value_not_signed_off",
      "citation_disposition": "Machina vendor page is a plausible primary vendor capability source for length, but the evidence is not mirrored for this JSON path.",
      "dimensional_formula_check": "12 ft x 0.3048 = 3.6576 m, rounded to 3.7 m.",
      "recommended_action": "keep_pending_primary_source_capture_and_engineer_review",
      "recommended_value": 3.7

---

## Australian Hollow Sections: SHS & RHS (data/catalog/au-shs.json & au-rhs.json)

## Auditor outcome: **HOLD — not CPEng/standards signed off**

The stored SHS/RHS geometry is internally consistent with the supplied AS/NZS 1163 corner-radius rule, but the draft packet overstates citation quality. Keep all `verified: false` flags. Do **not** mark this catalogue verified until a human engineer checks the official standard / manufacturer tables.

### Key citation downgrades

- **PDFCoffee AS/NZS 1163 links are not acceptable primary standard citations.** Use an official/licensed Standards Australia / Standards New Zealand copy.
- **Standards Australia news item** only confirms a standards release; it does not establish the exact stored catalogue values.
- **Austube capacity-chart snippets** support the presence of section designations, but are not clean tabular dimensional evidence unless page/table references are added.
- **Current radius sources only quote manufacturer min/max ranges**. The exact `r_out_mm` values are formula-consistent, but the draft must cite the exact AS/NZS 1163 corner-radius rule.
- Draft paths use `designation`; raw JSON uses `name`.
- Draft “unsupported higher-grade cross-check” is not present in the raw files and is truncated. Remove from this packet.

---

## Clean sign-off / audit table

| File | Entry | Stored value(s) | Audit result | Citation ruling | Required action | Verified |
|---|---:|---|---|---|---|---|
| `au-shs.json` | `family` | `SHS` | Matches raw. Consistent with section names. | Draft source is weak/unofficial for exact field. | Keep value; improve citation. | `false` |
| `au-shs.json` | `standard` | `AS/NZS 1163` | Matches raw. | PDFCoffee downgraded; Standards news not enough. | Keep value; cite official/licensed standard or manufacturer designation table. | `false` |
| `au-shs.json` | `grade` | `C350L0` | Matches raw. Draft “revise-value” is wrong because recommended value is identical. | Manufacturer quote supports `C350L0`; OCR `C350LO` must not be propagated. | Keep `C350L0`. | `false` |
| `au-shs.json` | `fy_mpa` | `350` | Matches raw. | Austube quote supports `fy = 350 MPa`; official standard still preferable. | Keep. | `false` |
| `au-shs.json` | metadata | `source: "see sources"`, `verified: false` | Matches raw. | `see sources` is only a pointer, not a source. | Keep `verified: false`. | `false` |
| `au-shs.json` | `SHS50x50x3.0` | `b=50`, `d=50`, `t=3`, `r=6` | Name/dimensions consistent. Radius: `t<=3`, expected `2.0t = 6 mm`; OK. | Exact radius not established by current raw source quotes. | Keep values; change draft path from `designation` to `name`; add exact AS/NZS radius citation. | `false` |
| `au-shs.json` | `SHS75x75x4.0` | `b=75`, `d=75`, `t=4`, `r=10` | Radius: `3<t<=6`, expected `2.5t = 10 mm`; OK. | Current source gives only range, not exact value. | Keep values; improve citation. | `false` |
| `au-shs.json` | `SHS100x100x5.0` | `b=100`, `d=100`, `t=5`, `r=12.5` | Radius: `2.5t = 12.5 mm`; OK. | Current source gives only range, not exact value. | Keep values; improve citation. | `false` |
| `au-shs.json` | `SHS150x150x6.0` | `b=150`, `d=150`, `t=6`, `r=15` | Radius: `2.5t = 15 mm`; OK. | Current source gives only range, not exact value. | Keep values; improve citation. | `false` |
| `au-rhs.json` | `family` | `RHS` | Matches raw. Consistent with section names. | Draft source is weak/unofficial for exact field. | Keep value; improve citation. | `false` |
| `au-rhs.json` | `standard` | `AS/NZS 1163` | Matches raw. | PDFCoffee downgraded. | Keep value; cite official/licensed standard or manufacturer designation table. | `false` |
| `au-rhs.json` | `grade` | `C350L0` | Matches raw. Draft “revise-value” is wrong because recommended value is identical. | Manufacturer quote supports `C350L0`; OCR `C350LO` must not be propagated. | Keep `C350L0`. | `false` |
| `au-rhs.json` | `fy_mpa` | `350` | Matches raw. | Austube quote supports `fy = 350 MPa`; official standard still preferable. | Keep. | `false` |
| `au-rhs.json` | metadata | `source: "see sources"`, `verified: false` | Matches raw. | `see sources` is only a pointer, not a source. | Keep `verified: false`. | `false` |
| `au-rhs.json` | `RHS100x50x4.0` | `b=50`, `d=100`, `t=4`, `r=10` | RHS name convention consistent: major `100`, minor `50`. Radius: `2.5t = 10 mm`; OK. | Current source gives only range, not exact value. | Keep values; improve citation. | `false` |
| `au-rhs.json` | `RHS150x100x5.0` | `b=100`, `d=150`, `t=5`, `r=12.5` | RHS name convention consistent: major `150`, minor `100`. Radius: `2.5t = 12.5 mm`; OK. | Current source gives only range, not exact value. | Keep values; improve citation. | `false` |
| Draft-only | unsupported higher-grade cross-check | “No C450L0 entries…” | Not in raw JSON; draft entry is truncated. | Not auditable as a stored value. | Remove from this packet. | `false` |

Notes: AS 4100 `E = 200,000 MPa`, `phi = 0.9`, and AA5005-H34 strain checks are not present in these two raw catalogue files.

---

```json
{
  "group": "catalog-au-shs-rhs",
  "audit_outcome": "hold_not_signed_off",
  "verified": false,
  "human_engineer_signoff_required": true,
  "global_checks": {
    "raw_files_reviewed": [
      "data/catalog/au-shs.json",
      "data/catalog/au-rhs.json"
    ],
    "draft_packet_status": "incomplete_or_truncated_at_unsupported_higher_grade_cross_check",
    "corner_radius_rule_used": "AS/NZS 1163 criterion supplied for audit: r_out = 2.0t for t <= 3 mm; 2.5t for 3 < t <= 6 mm; 3.0t for t > 6 mm",
    "as4100_E_phi_check": "not_applicable_to_supplied_raw_files_no_E_or_phi_fields_present",
    "aa5005_h34_strain_check": "not_applicable_to_supplied_raw_files_no_aluminium_or_strain_fields_present",
    "all_existing_verified_flags_must_remain_false": true
  },
  "citation_downgrades": [
    {
      "source": "AS/NZS 1163 hosted on PDFCoffee",
      "downgraded_to": "uncontrolled_secondary_copy",
      "reason": "Unofficial hosting; cannot be treated as a primary standards citation for sign-off.",
      "verified": false
    },
    {
      "source": "Standards Australia news item",
      "downgraded_to": "context_only",
      "reason": "Confirms existence/release of the standard but does not establish exact stored catalogue values.",
      "verified": false
    },
    {
      "source": "Austube Mills capacity-chart snippets",
      "downgraded_to": "manufacturer_support_for_designation_occurrence_only",
      "reason": "Bounded text snippets show section designations but are not clean dimensional/radius tables without exact page/table references.",
      "verified": false
    },
    {
      "source": "Austube Mills radius range note",
      "downgraded_to": "range_check_only",
      "reason": "Supports min/max outside radius range but does not establish the exact stored r_out_mm values.",
      "verified": false
    },
    {
      "source": "Neon verdict / advisor review / antigravity search method notes",
      "downgraded_to": "internal_process_metadata_only",
      "reason": "These are not independent technical sources.",
      "verified": false
    }
  ],
  "draft_defects": [
    {
      "issue": "draft_uses_designation_field",
      "affected_paths": [
        "data/catalog/au-shs.json :: sections[*] :: designation",
        "data/catalog/au-rhs.json :: sections[*] :: designation"
      ],
      "raw_field_name": "name",
      "recommended_action": "change_packet_paths_to_sections[*]::name",
      "verified": false
    },
    {
      "issue": "grade_recommended_action_inconsistent",
      "affected_paths": [
        "data/catalog/au-shs.json :: grade",
        "data/catalog/au-rhs.json :: grade"
      ],
      "stored_value": "C350L0",
      "draft_recommended_action": "revise-value",
      "correct_recommended_action": "keep",
      "reason": "Recommended value is identical to stored value; OCR rendering as C350LO should not override C350L0.",
      "verified": false
    },
    {
      "issue": "unsupported_draft_entry_not_in_raw_json",
      "affected_path": "data/catalog/au-shs.json :: unsupported higher-grade cross-check",
      "recommended_action": "remove_from_catalogue_verification_packet",
      "verified": false
    }
  ],
  "files": [
    {
      "path": "data/catalog/au-shs.json",
      "verified": false,
      "top_level_fields": [
        {
          "field": "family",
          "stored_value": "SHS",
          "matches_raw": true,
          "data_check": "consistent_with_SHS_section_names",
          "citation_status": "source_incomplete_for_primary_signoff",
          "recommended_action": "keep",
          "recommended_value": "SHS",
          "verified": false
        },
        {
          "field": "standard",
          "stored_value": "AS/NZS 1163",
          "matches_raw": true,
          "data_check": "expected_for_Australian_cold_formed_structural_hollow_sections",
          "citation_status": "pdfcoffee_downgraded_official_standard_citation_required",
          "recommended_action": "keep_and_replace_or_supplement_citation",
          "recommended_value": "AS/NZS 1163",
          "verified": false
        },
        {
          "field": "grade",
          "stored_value": "C350L0",
          "matches_raw": true,
          "data_check": "consistent_with_raw_source_quote_For_Grade_C350L0",
          "citation_status": "manufacturer_quote_supports_value_but_official_standard_preferred",
          "recommended_action": "keep",
          "recommended_value": "C350L0",
          "verified": false
        },
        {
          "field": "fy_mpa",
          "stored_value": 350,
          "matches_raw": true,
          "data_check": "consistent_with_raw_quote_fy_equals_350_MPa",
          "citation_status": "manufacturer_quote_supports_value",
          "recommended_action": "keep",
          "recommended_value": 350,
          "verified": false
        },
        {
          "field": "source",
          "stored_value": "see sources",
          "matches_raw": true,
          "data_check": "metadata_pointer_only",
          "citation_status": "not_a_technical_source",
          "recommended_action": "keep_or_replace_with_explicit_source_ids",
          "recommended_value": "see sources",
          "verified": false
        },
        {
          "field": "verified",
          "stored_value": false,
          "matches_raw": true,
          "data_check": "correct_pending_human_engineering_signoff",
          "citation_status": "not_applicable",
          "recommended_action": "keep_false",
          "recommended_value": false,
          "verified": false
        },
        {
          "field": "sources",
          "stored_value_count": 1,
          "matches_raw": true,
          "data_check": "top_level_source_supports_grade_fy_only_not_all_fields",
          "citation_status": "scope_must_be_limited",
          "recommended_action": "keep_but_add_precise_standard_and_section_table_sources",
          "verified": false
        }
      ],
      "sections": [
        {
          "index": 0,
          "name": "SHS50x50x3.0",
          "verified": false,
          "stored": {
            "name": "SHS50x50x3.0",
            "b_mm": 50,
            "d_mm": 50,
            "t_mm": 3,
            "r_out_mm": 6,
            "source": "see sources",
            "section_verified": false,
            "sources_count": 2
          },
          "raw_match": true,
          "designation_dimension_check": {
            "designation_consistent_with_b_d_t": true,
            "expected_b_mm": 50,
            "expected_d_mm": 50,
            "expected_t_mm": 3
          },
          "corner_radius_check": {
            "rule_band": "t <= 3 mm",
            "multiplier": 2.0,
            "expected_r_out_mm": 6,
            "stored_r_out_mm": 6,
            "formula_consistent": true,
            "manufacturer_range_mm": [
              4.5,
              9
            ],
            "within_manufacturer_range": true
          },
          "citation_status": "designation_occurrence_supported_by_manufacturer_snippet; exact_radius_requires_official_AS_NZS_1163_radius_rule_citation",
          "recommended_action": "keep_values_fix_citations_and_path_name",
          "verified": false
        },
        {
          "index": 1,
          "name": "SHS75x75x4.0",
          "verified": false,
          "stored": {
            "name": "SHS75x75x4.0",
            "b_mm": 75,
            "d_mm": 75,
            "t_mm": 4,
            "r_out_mm": 10,
            "source": "see sources",
            "section_verified": false,
            "sources_count": 2
          },
          "raw_match": true,
          "designation_dimension_check": {
            "designation_consistent_with_b_d_t": true,
            "expected_b_mm": 75,
            "expected_d_mm": 75,
            "expected_t_mm": 4
          },
          "corner_radius_check": {
            "rule_band": "3 < t <= 6 mm",
            "multiplier": 2.5,
            "expected_r_out_mm": 10,
            "stored_r_out_mm": 10,
            "formula_consistent": true,
            "manufacturer_range_mm": [
              7.2,
              12
            ],
            "within_manufacturer_range": true
          },
          "citation_status": "designation_occurrence_supported_by_manufacturer_snippet; exact_radius_requires_official_AS_NZS_1163_radius_rule_citation",
          "recommended_action": "keep_values_fix_citations_and_path_name",
          "verified": false
        },
        {
          "index": 2,
          "name": "SHS100x100x5.0",
          "verified": false,
          "stored": {
            "name": "SHS100x100x5.0",
            "b_mm": 100,
            "d_mm": 100,
            "t_mm": 5,
            "r_out_mm": 12.5,
            "source": "see sources",
            "section_verified": false,
            "sources_count": 2
          },
          "raw_match": true,
          "designation_dimension_check": {
            "designation_consistent_with_b_d_t": true,
            "expected_b_mm": 100,
            "expected_d_mm": 100,
            "expected_t_mm": 5
          },
          "corner_radius_check": {
            "rule_band": "3 < t <= 6 mm",
            "multiplier": 2.5,
            "expected_r_out_mm": 12.5,
            "stored_r_out_mm": 12.5,
            "formula_consistent": true,
            "manufacturer_range_mm": [
              9,
              15
            ],
            "within_manufacturer_range": true
          },
          "citation_status": "designation_occurrence_supported_by_manufacturer_snippet; exact_radius_requires_official_AS_NZS_1163_radius_rule_citation",
          "recommended_action": "keep_values_fix_citations_and_path_name",
          "verified": false
        },
        {
          "index": 3,
          "name": "SHS150x150x6.0",
          "verified": false,
          "stored": {
            "name": "SHS150x150x6.0",
            "b_mm": 150,
            "d_mm": 150,
            "t_mm": 6,
            "r_out_mm": 15,
            "source": "see sources",
            "section_verified": false,
            "sources_count": 2
          },
          "raw_match": true,
          "designation_dimension_check": {
            "designation_consistent_with_b_d_t": true,
            "expected_b_mm": 150,
            "expected_d_mm": 150,
            "expected_t_mm": 6
          },
          "corner_radius_check": {
            "rule_band": "3 < t <= 6 mm",
            "multiplier": 2.5,
            "expected_r_out_mm": 15,
            "stored_r_out_mm": 15,
            "formula_consistent": true,
            "manufacturer_range_mm": [
              10.8,
              18
            ],
            "within_manufacturer_range": true
          },
          "citation_status": "designation_occurrence_supported_by_manufacturer_snippet; exact_radius_requires_official_AS_NZS_1163_radius_rule_citation",
          "recommended_action": "keep_values_fix_citations_and_path_name",
          "verified": false
        }
      ]
    },
    {
      "path": "data/catalog/au-rhs.json",
      "verified": false,
      "top_level_fields": [
        {
          "field": "family",
          "stored_value": "RHS",
          "matches_raw": true,
          "data_check": "consistent_with_RHS_section_names",
          "citation_status": "source_incomplete_for_primary_signoff",
          "recommended_action": "keep",
          "recommended_value": "RHS",
          "verified": false
        },
        {
          "field": "standard",
          "stored_value": "AS/NZS 1163",
          "matches_raw": true,
          "data_check": "expected_for_Australian_cold_formed_structural

---

## Australian CHS & Aluminium Sheet Cladding (data/catalog/au-chs.json & data/cladding/au-aluminium.json)

## Auditor verdict

**Not signed off.** The two repo files are mostly **dimensionally internally consistent**, but the draft repeatedly overstates citation quality. Most “primary-source-ready” entries should be downgraded to **supplier/manufacturer catalogue supported** or **standard-identity-only**. All repo `verified: false` flags must remain `false` pending human engineer/CPEng sign-off.

Key strict findings:

- **CHS data:** section names, OD and wall thickness are internally consistent. `fy_mpa = 350` is supported by the Austube quote, but Austube is not the primary AS/NZS 1163 standard.  
- **CHS corner radii:** not stored. RHS/SHS corner-radius rules are **not applicable to CHS** and must not be inferred here.
- **Aluminium sheet dimensions:** names, thickness, width and length are internally consistent and match the raw Vulcan stock rows.  
- **Aluminium min roll radius = 0.6 m:** **not source-verified**. It is a fabrication/design assumption only; requires rolling shop/fabricator confirmation.
- **AA5005-H34 material properties:** not stored in the raw file. If later used, note that `sigma0.2 / E = 105–115 MPa / 69,000 MPa = 0.00152–0.00167`; `0.002` is a 0.2% proof-offset convention, not the elastic yield strain.
- **AS 4100 values E = 200,000 MPa and phi = 0.9:** not present in the provided JSON files, so no sign-off is possible from this packet.

---

## Clean Markdown sign-off table

| Path / item | Stored value | Dimensional / formula audit | Citation audit | Auditor action | Sign-off |
|---|---:|---|---|---|---|
| `data/catalog/au-chs.json :: family` | `CHS` | Consistent with all section names. | Indirectly supported by section designations. | Keep. | **No — keep `verified:false`** |
| `data/catalog/au-chs.json :: standard` | `AS/NZS 1163` | No dimensional formula attached. | Standards preview only establishes standard identity/edition; does not verify clause-level values. Downgrade from “primary-source-ready” to **standard-identity-only**. | Keep, or optionally revise to `AS/NZS 1163:2016` if edition tracking is required. | **No** |
| `data/catalog/au-chs.json :: grade` | `C350L0` | Grade designation consistent with `fy_mpa = 350`. | Austube is manufacturer/supplier evidence, not the paywalled primary standard. | Keep; downgrade citation to **manufacturer-supported**. | **No** |
| `data/catalog/au-chs.json :: fy_mpa` | `350` | Consistent with C350 grade naming. | Raw Austube quote explicitly states `For Grade C350L0: fy = 350 MPa`. Still secondary/manufacturer evidence. | Keep; obtain AS/NZS 1163 clause for formal sign-off. | **No** |
| `data/catalog/au-chs.json :: source` | `see sources` | Metadata only. | Acceptable but source quality is mixed/secondary. | Keep, but clarify source scope if revised. | **No** |
| `data/catalog/au-chs.json :: verified` | `false` | Correct. | Correct status. | Keep `false`. | **No** |
| `sections[0] :: name, od_mm, t_mm` | `CHS88.9x4.0`, `88.9`, `4` | Name parses correctly. `ID = 88.9 - 2×4 = 80.9 mm`; `D/t = 22.225`. | Austube quote confirms designation `88.9 x 4.0 CHS`; sufficient for nominal OD/thickness, not primary standard. | Keep; downgrade to **designation-supported**. | **No** |
| `sections[1] :: name, od_mm, t_mm` | `CHS114.3x4.5`, `114.3`, `4.5` | Name parses correctly. `ID = 114.3 - 2×4.5 = 105.3 mm`; `D/t = 25.4`. | Austube quote confirms designation `114.3 x 4.5 CHS`; secondary evidence. | Keep; downgrade to **designation-supported**. | **No** |
| `sections[2] :: name, od_mm, t_mm` | `CHS168.3x6.4`, `168.3`, `6.4` | Name parses correctly. `ID = 168.3 - 2×6.4 = 155.5 mm`; `D/t = 26.297`. | Austube quote confirms designation `168.3 x 6.4 CHS`; secondary evidence. | Keep; downgrade to **designation-supported**. | **No** |
| `au-chs sources[0]` | Austube quote for `fy = 350 MPa` | Supports `fy_mpa`. | Manufacturer/design-capacity-table evidence, not AS/NZS 1163 full text. | Retain but classify as secondary. | **No** |
| `au-chs sources[1..3]` | Austube CHS designation snippets | Support listed section designations. | Snippets are bounded but context-limited; adequate for nominal designation only. | Retain; do not use for full geometric property sign-off. | **No** |
| CHS corner radius / derived geometry | Not stored | RHS/SHS external corner-radius rules are not applicable to CHS. No `r_out_mm`, area, inertia or section-modulus fields are stored. | Draft row correctly notes no stored value, but any AS/NZS 1163 dimensional clause remains paywalled. | No action for CHS; do not infer RHS/SHS radii. | **No** |
| `data/cladding/au-aluminium.json :: material` | `aluminium sheet` | Generic value; sheet names imply `AL5005`. | Raw Vulcan source rows identify `5005-H34`, but the stored material field omits alloy/temper. | Revise to add explicit per-sheet `alloy: AA5005`, `temper: H34`. | **No** |
| `data/cladding/au-aluminium.json :: source` | `design assumption; see basis` | Misleading for whole file: dimensions are source-supported; roll radius is assumption. | Basis should be field-specific. | Revise to distinguish stock dimensions from roll-radius assumption. | **No** |
| `data/cladding/au-aluminium.json :: verified` | `false` | Correct. | Correct status. | Keep `false`. | **No** |
| `sheets[0] :: name, thickness, width, length` | `AL5005-3.0-1200x2400`, `3`, `1.2`, `2.4` | Name parses correctly: 3.0 mm, 1200 × 2400 mm. Vulcan mass check: `0.003×1.2×2.4×2710 ≈ 23.414 kg`. | Raw Vulcan row exactly supports size and `5005-H34`; supplier catalogue, not standard primary source. | Keep dimensional fields. | **No** |
| `sheets[0] :: min_roll_radius_m` | `0.6` | `R/t = 0.6 / 0.003 = 200t`. Internally possible but not validated. | No raw source supports 0.6 m minimum roll radius. AS/NZS 1734 reference in draft gives no clause. | Mark as fabrication/design assumption; obtain shop confirmation. | **No** |
| `sheets[1] :: name, thickness, width, length` | `AL5005-3.0-1200x3000`, `3`, `1.2`, `3` | Name parses correctly: 3.0 mm, 1200 × 3000 mm. Vulcan mass check: `0.003×1.2×3.0×2710 = 29.268 kg`. | Raw Vulcan row exactly supports size and `5005-H34`; supplier catalogue. | Keep dimensional fields. | **No** |
| `sheets[1] :: min_roll_radius_m` | `0.6` | `R/t = 200t`. | No source verification. | Shop/fabricator confirmation required. | **No** |
| `sheets[2] :: name, thickness, width, length` | `AL5005-3.0-1500x3000`, `3`, `1.5`, `3` | Name parses correctly: 3.0 mm, 1500 × 3000 mm. Vulcan mass check: `0.003×1.5×3.0×2710 = 36.585 kg`. | Raw Vulcan row exactly supports size and `5005-H34`; supplier catalogue. | Keep dimensional fields. | **No** |
| `sheets[2] :: min_roll_radius_m` | `0.6` | `R/t = 200t`. | No source verification. | Shop/fabricator confirmation required. | **No** |
| `au-aluminium sources[0..2]` | Vulcan stock rows | Internally consistent with stored dimensions and nominal masses. | Supplier catalogue evidence only; URL filename indicates NZ/aluminium plate data sheet, so do not call it Australian primary standard evidence. | Retain for stock-size support; add Australian supplier/standard sources if needed. | **No** |
| `au-aluminium basis` | `design-assumption` | Applies mainly to unsupported value, apparently roll radius. | Current wording conflicts with source-supported sheet sizes. | Revise basis wording. | **No** |
| Draft Capral / Edcon aluminium citations | Not in raw repo file | May support market availability if added, but not currently embedded in raw JSON. | Capral supplier data is secondary; Edcon retailer data is weaker. | Do not rely on them unless added to repo sources with captured quotes. | **No** |
| Aluminium material property note | Not stored | `105/69000 = 0.00152`; `115/69000 = 0.00167`; `0.002` is not `fy/E`. | Capral property data is supplier/AS 1866-derived, not primary AS 1866 unless clause obtained. | Do not add/use `epsilon_y = 0.002` as elastic yield strain. | **No** |
| AS 4100 `E`, `phi` | Not stored | Cannot verify from these files. | No source in packet. | No sign-off from this audit. | **No** |

---

```json
{
  "group": "catalog-au-chs-and-aluminium",
  "audit_status": "not_signed_off",
  "overall_verified": false,
  "engineer_signed_off": false,
  "verified_flags_must_remain_false": [
    "data/catalog/au-chs.json::verified",
    "data/cladding/au-aluminium.json::verified"
  ],
  "files": [
    {
      "path": "data/catalog/au-chs.json",
      "stored_verified": false,
      "overall_status": "internally dimensionally consistent, but citation quality downgraded",
      "field_results": [
        {
          "path": "data/catalog/au-chs.json::family",
          "stored_value": "CHS",
          "classification_after_audit": "internally-consistent-derived",
          "verified": false,
          "finding": "All listed section names are circular hollow section designations.",
          "recommended_action": "keep"
        },
        {
          "path": "data/catalog/au-chs.json::standard",
          "stored_value": "AS/NZS 1163",
          "classification_after_audit": "standard-identity-only",
          "verified": false,
          "finding": "Standards preview can identify the standard/edition but does not establish clause-level dimensional or material values. Stored value omits edition.",
          "recommended_action": "keep_or_optionally_revise_to_AS/NZS_1163:2016_if_edition_tracking_required"
        },
        {
          "path": "data/catalog/au-chs.json::grade",
          "stored_value": "C350L0",
          "classification_after_audit": "manufacturer-supported",
          "verified": false,
          "finding": "Austube evidence supports C350L0 context, but it is not the primary AS/NZS 1163 full-text source.",
          "recommended_action": "keep_with_downgraded_citation"
        },
        {
          "path": "data/catalog/au-chs.json::fy_mpa",
          "stored_value": 350,
          "classification_after_audit": "manufacturer-supported-exact",
          "verified": false,
          "finding": "Raw Austube quote explicitly states that for Grade C350L0, fy = 350 MPa.",
          "recommended_action": "keep_obtain_primary_standard_clause_for_engineering_signoff"
        },
        {
          "path": "data/catalog/au-chs.json::source",
          "stored_value": "see sources",
          "classification_after_audit": "metadata",
          "verified": false,
          "finding": "Acceptable pointer, but source list is not primary-standard evidence.",
          "recommended_action": "keep_or_expand_source_scope_notes"
        },
        {
          "path": "data/catalog/au-chs.json::verified",
          "stored_value": false,
          "classification_after_audit": "correct_status",
          "verified": false,
          "finding": "False status is appropriate because no human engineer sign-off is provided.",
          "recommended_action": "keep_false"
        },
        {
          "path": "data/catalog/au-chs.json::sections[0]",
          "stored_value": {
            "name": "CHS88.9x4.0",
            "od_mm": 88.9,
            "t_mm": 4
          },
          "classification_after_audit": "designation-supported",
          "verified": false,
          "finding": "Name parses as OD 88.9 mm and thickness 4.0 mm. Internal diameter check gives 80.9 mm. D/t = 22.225.",
          "recommended_action": "keep"
        },
        {
          "path": "data/catalog/au-chs.json::sections[1]",
          "stored_value": {
            "name": "CHS114.3x4.5",
            "od_mm": 114.3,
            "t_mm": 4.5
          },
          "classification_after_audit": "designation-supported",
          "verified": false,
          "finding": "Name parses as OD 114.3 mm and thickness 4.5 mm. Internal diameter check gives 105.3 mm. D/t = 25.4.",
          "recommended_action": "keep"
        },
        {
          "path": "data/catalog/au-chs.json::sections[2]",
          "stored_value": {
            "name": "CHS168.3x6.4",
            "od_mm": 168.3,
            "t_mm": 6.4
          },
          "classification_after_audit": "designation-supported",
          "verified": false,
          "finding": "Name parses as OD 168.3 mm and thickness 6.4 mm. Internal diameter check gives 155.5 mm. D/t = 26.296875.",
          "recommended_action": "keep"
        }
      ],
      "source_assessment": [
        {
          "source_index": 0,
          "classification_after_audit": "manufacturer_design_manual_secondary",
          "verified": false,
          "supports": [
            "grade context",
            "fy_mpa"
          ],
          "does_not_support": [
            "primary AS/NZS 1163 clause-level verification",
            "full dimensional tolerance verification"
          ],
          "recommended_action": "retain_but_do_not_call_primary"
        },
        {
          "source_index": 1,
          "classification_after_audit": "manufacturer_designation_snippet",
          "verified": false,
          "supports": [
            "CHS88.9x4.0 designation"
          ],
          "does_not_support": [
            "full section property verification",
            "dimensional tolerance verification"
          ],
          "recommended_action": "retain_as_designation_support"
        },
        {
          "source_index": 2,
          "classification_after_audit": "manufacturer_designation_snippet",
          "verified": false,
          "supports": [
            "CHS114.3x4.5 designation"
          ],
          "does_not_support": [
            "full section property verification",
            "dimensional tolerance verification"
          ],
          "recommended_action": "retain_as_designation_support"
        },
        {
          "source_index": 3,
          "classification_after_audit": "manufacturer_designation_snippet",
          "verified": false,
          "supports": [
            "CHS168.3x6.4 designation"
          ],
          "does_not_support": [
            "full section property verification",
            "dimensional tolerance verification"
          ],
          "recommended_action": "retain_as_designation_support"
        }
      ],
      "formula_checks": [
        {
          "check": "CHS name parse",
          "result": "pass",
          "verified": false,
          "details": "All CHS names match stored OD and wall thickness values."
        },
        {

