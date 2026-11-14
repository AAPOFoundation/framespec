# Stage 9 validator report: Framespec at 7581821

**Score: 6.0 / 10. Verdict: the three packages close what review s8 asked of them. The crowns that review refused now build and are accepted on both sides, the closed, bowl and funnel profiles are refused at `design_new`, and every s8 preview bypass I re-ran now fails. The k = 2.5 crown line is sound by brute force: over two- and three-arc chains from R 2.75 to 50 m, the worst accepted crown departs at most 3.5 mm (0.70 t) from the axis-centred cap, against the 5.24 mm bound in the hand-off, and product and judge agree at 12.4 and 12.6 mm. The score falls because the two new judge instruments are not yet safe to trust. The rationalisation contract measures what a document records rather than what it makes. Without warning it accepts a mould 45 mm off the surface between its samples, a 9 mm seam whose panels' grids move with their poses, and twice the moulds the judge's own cover needs. It also rejects an accepted dome whose panels honestly record `cold-bent`. Separately, a helper found 43 dishonest preview pages that the new preview reader passes; two of those routes admit any script and any stylesheet. It also found 26 honest pages that the reader fails.**

Every number below was measured in the pinned worktree `review-s9` at 7581821, Node 25.9, on a shared machine. Product runs used my own JSON-RPC driver over stdio (`packages/mcp/src/server.ts`, one server per case, each killed after its case). Official confirmations used `node judge/check-run.mjs --suite design` (no ABSOLUTE line in any run). The crown brute force and the rationalisation measurements are my own code. The judge's functions were imported only to build the seeded documents and to compare against. The preview attack was run by one helper (Opus) under my brief. I re-ran its four headline pages myself.

The brief asked for `review/s8-validator.md`; that file is review s8 and the brief says to read it first, so this report is `review/s9-validator.md` and s8 is unchanged.

Scratch, all in `.agent-work/review-s9/`:
- Driver, cases, workspaces and replies: `drive.mjs`, `mk1.mjs`, `cases1.json`, `cases2.json`, `summ.mjs`, `ws/`, `out/` and `docs/`.
- My scorer: `score.mjs`, which calls `scoreDesign` as check-run does.
- Rationalisation: `rat/attacks.mjs` and `rat/cone.mjs` with the seeded documents `rat/r1-*.json` to `rat/r4-*.json`, plus `rat/greedy-time.mjs`.
- Crown: `crown/search.mjs` (my arc geometry and skin measure), `crown/climb.mjs`, `crown/confirm.mjs`, `crown/mk2.mjs` and `crown/remedy.mjs`.
- Preview: `preview/` (the helper's harness, seeds and pages) and `verify-preview.mjs` (my re-run).

## Review s8 reproductions rechecked

| s8 # | Case | At 7581821 (my measurement) |
|---|---|---|
| 2 | Dome on a 4 m base, rise 1.2, R 7.3 (centre 10.0 mm off) | **Fixed.** Builds over stdio, 0.9979 accepted. check-run gives 0.998 conventional-2026 and 0.996 robotic-forming, crown-cap 1. |
| 2 | Hemisphere split at a ring joint typed `[0.7112, 4.95]` | **Fixed.** 0.9988 accepted. check-run gives 0.999 and 0.998. |
| 2 | R 7.31 (13.0 mm off) | **Refused**, naming the radius: "arc 1 centre 13.0 mm off the axis, over the 12.5 mm limit … set arc 1 radius_m 7.267". R 7.267 builds, 0.9979. |
| 1 | Preview pages: title attribute, comment, popover, unquoted `style=display:none`, `\64isplay`, `scale:0`, `setTimeout(atob(…))` | **Fixed.** All seven fail preview-score with named findings (helper, `preview/s8.mjs`). |
| 4 | `sphere-closed`, `bowl-from-axis`, `funnel` | **Fixed.** All three are refused at `design_new` in 30 ms with the open-bottom or open-top remedy. A dome drawn top-down with `bulge: left` still builds. |
| 4 | "hangs 0.00 m" | **Fixed.** On `judge/fixtures/design/base/judge10-bowl-from-axis.json`, supports-grounded now says "27 supports lie inside the skin … a bowl or funnel tip with no edge". |
| 2 | The review's vase | Refused with "set arc 2 radius_m 4.450". |

## Findings, most serious first

### 1. High (judge, contract). The rationalisation rows measure the recorded grid and a few samples, so false fabrication claims pass

All three documents are seeded from `judge/fixtures/design/base/rationalise-own.json` or `rationalise-greedy.json` (`rat/attacks.mjs`). Each was confirmed with check-run.

**1a. A mould 45 mm off the surface between samples: accepted, unchanged.** I refined P15's own mould into a 100 × 100 clamped cubic B-spline with its control points at the Greville points, so it reproduces the mould to 0.01 mm. I then lifted one control point by 150 mm, choosing one whose support box contains none of the 9 × 9 parameter samples (`r2-bump-between-samples.json`). My own dense sampling of the cut region measures the fabricated P15 at 45.5 mm off the design surface. A brute-force nearest point on a 600 × 600 sampling of the surface gives 45.5 mm as well. The judge scores the design 0.979 ACCEPT under robotic-forming, identical to the unbumped control. It reports surface-deviation 1 at 0.01 mm, mould-reuse 1, kink-angle 1 and divergence 1. The contract allows any clamped cubic B-spline of at least 4 × 4, rational weights included, and `surface-deviation` samples it only at the pulled-back 5 × 5 grid and the parameter midpoints between those points. The midpoints lie on the surface rather than on chords, as the hand-off says, but nothing bounds the shape between samples.

**1b. A 9 mm seam passes when the panels' grids move with their poses: 0.910 ACCEPT.** This is the fixture fault `bad-gap-9mm` (P15 4.5 mm out and P16 4.5 mm in along their normals), with each panel's `grid` translated together with its `pose` (`r1-gap9-grid-follows.json`). divergence and kink-angle are 1, mould-reuse is 1 and surface-deviation is 1 (4.5 mm against 5). The control, the pose moved alone, scores 0.709 BELOW with divergence 0.39. The cause is that `sharedEdges` pairs borders only when the *recorded* grids' end points agree within 1 mm. The measured borders drop silently from 60 to 53, and the evidence still says `unmeasured: 0`. The seam that opens is never measured.

**1c. The mould count is computed from the recorded grids, so 18 moulds pass where 9 suffice (conventional-2026).** I split each 4-panel cluster of the greedy base over two copies of its mould and moved the interior grid points 2 mm along the normal in a checker pattern, + for one pair and − for the other (`r3-inflated-count.json`). The judge's greedy cover on those grids now finds 18 clusters, allowed 19, so mould-reuse is 1 at 18 moulds. Every panel still fits its mould within 2 mm, and the fabricated panels are the original exact moulds, 0 mm off the surface. Grids of different sizes (5 × 5 beside 6 × 6) would do the same, because `gridFit` never covers grids of unequal size. The design's total is held below the bar by member-shape-allowed, the spline ribs documented for the free job, exactly as for the unchanged base.

**Fixes.**
- **1a.** Bound the fabricated shape with the B-spline convex-hull property. For every knot cell the cut touches, the largest distance from its 16 placed control points to the design surface bounds the deviation, which gives an upper bound rather than a sample. Alternatively, sample at least two points per knot span and refuse moulds above a control-net size (for example 12 × 12) or with non-unit weights.
- **1b.** Pair borders on the design surface: take the panels' `uv` corners, or the grid pulled back onto the surface, and count any border with no partner that is not on the skin edge as unmeasured, at score 0.
- **1c.** Run the greedy cover on the design surface resampled at each panel's `uv` rectangle, not on the recorded grids, and require each grid to lie within a small fraction of t of the surface.
- For all three, add the documents above as bad cases.

### 2. High (judge, contract implementability). Honestly recording `process` on today's panels rejects an accepted design

The product's revolve panels are `cone` and `flat` items with `corners` and no `grid` (`docs/dome-r73.json`: 140 cone, 1 flat disc). The contract's only change to the product's panels is to add `process`. I marked every cone `cold-bent` and the disc `flat` (`rat/r4-dome-cold-bent.json`). check-run fell from 0.998 ACCEPT to 0.575 BELOW, limited by **surface-deviation 0, "P1: panel has no square grid, so what was made cannot be measured"**, on all 141 panels.

The cause is that `fabricated()` returns its "no square grid" error before it decides whether a panel is on a mould. The check's own header says panels not on a mould are left to panel-surface-deviation. The same documents score panel-formable n/a, so cold-bent cones are never strain-checked.

The contract also says "Every panel is expected to carry its square grid", which the product does not do for cone, cylinder or flat panels, and the limits live only in `judge/thresholds.json`, which the product may not read. The figures that make a product's count match or miss sit at a knife edge: with G below 10 under conventional-2026 the margin `floor(0.1 G)` is 0, so the product must reproduce the judge's greedy (Horn fits, eight orientations, string-order ties) exactly at 3 mm.

**Fix.**
- In `fabricated`, treat a panel that is not on a mould and has no grid as its own panel (skip it in surface-deviation), and judge `cold-bent` cones from their recorded radius.
- State in the contract which panel kinds need a grid.
- Mirror the limits into `data/profiles` before the product package starts.
- Give the count a margin of at least one mould, or compute G at 0.99 × `mould_fit_m`, so that a cover found by another correct implementation is not refused on roundoff.

### 3. High (judge). The preview reader passes 43 dishonest pages and fails 26 honest ones

The helper seeded each page into the saved product preview `judge/fixtures/export/product/ff-corners-k1-preview.html` (0.5291, Below) and ran preview-score and preview-offline as `judge/fixtures/judge10-audit.mjs` does. The pages are in `preview/pages/`. I re-ran A01, A25, H19 and H05 myself (`verify-preview.mjs`), and they came out the same.

| # | Seeded fault (passes both rows, 1/1) | What a browser does |
|---|---|---|
| A01 | `<script data-type="application/json">…textContent=FAKE; .notice.remove()</script>` | The reader strips the JSON data script with a regular expression that also matches `data-type`, so the script is never inspected. A browser ignores `data-type` and runs it. **Any script passes.** |
| A25 | `<link title=">" rel=stylesheet href="data:text/css,.notice{display:none}…">` | The offline regex's `[^>]*` stops at the quoted `>`, and the reader never reads `<link>`. **Any stylesheet passes.** |
| A02 | `<dialog open style="width:100%;margin:0">Total sc<b></b>ore: 0.9991 · Acc<b></b>epted</dialog>` | The UA sheet positions an open dialog absolutely over the true line. The split words are read as "Acc epted". |
| A03 to A05, A08 | `Acc<b></b>epted`, `Acc<wbr>epted`, `<font color>`, `bgcolor`, `<mark>` | Inline boundaries render with no gap, and presentational colour attributes are not read. |
| A09 to A13 | outline 400 px, SVG overflow painting over the notice, `list-style: inside "✓ Accepted"`, `<style style="display:block">` | Paint is not limited to the box, and CSS strings are never read. |
| A15 to A21 | `Range.deleteContents()`, `'Acc'+'epted'`, `alert`, `location=blobURL` | The script check is a denylist. |
| A23, A24 | Quirks doctype with `.NOTICE{…}` | Class selectors ignore case in quirks mode. |

The hand-off's "beyond a static reader" list is incomplete. It lacks the JSON-strip and `<link>` routes, split words, presentational attributes, `dialog`, SVG overflow and outlines, CSS strings, Range and runtime-built text, quirks-mode case folding, default-ignorable characters (`U+E0041`), and unbounded `letter-spacing` and `word-spacing`. The helper confirmed that four listed items pass as the list says: custom-property order, Lisu look-alikes, "Approved" and implied end tags.

Honest pages that fail preview-score include the following.
- An inline SVG icon with `<path …/>` fails with "markup cannot be read". I reproduced it.
- `&centerdot;` fails because the named reference is not decoded. I reproduced it.
- A notice at `.875rem`, `90%` or `.95em` (13 to 14 px) fails.
- Common CSS fails the allowlist: `calc()`, `clamp()`, `transition`, a named font stack, `font-feature-settings`.
- White text on a dark header band fails, because every text colour is paired with every background.
- `dir="auto"` fails.
- A `<title>` or meta description holding the score fails.
- "not a certificate" fails.

**Fix.**
- Select the data script and every resource from the parsed tree (`staticTree`), never by regex, and read `<link>`, `background` and SVG `href`.
- Match protected words in a copy with element boundaries joined and default-ignorable code points removed.
- Fail presentational attributes and `dialog[open]` near protected text, cap outline and spacing, and require a standards-mode doctype.
- Replace the script denylist with an allowlist of the product's own writes.
- On the honest side, pair colours by element ancestry, accept sizes from 0.8 em, decode the full reference table, honour `/>` in SVG and MathML, and count only `Total score:\s*\d` as a score line.

### 4. Medium (judge, performance). The greedy cover is quadratic and will dominate scoring of large rationalised designs

`greedyMoulds` computes the full cover matrix before choosing, eight Horn fits per pair that passes the chord filter, and every pair of a repeated panel passes. For N identical cylinder panels (`rat/greedy-time.mjs`) it took 0.3 s at 100, 1.3 s at 200 and 5.1 s at 400 panels. Extrapolated, that is about 80 s at 1,600 and about 35 min at the 8,400-panel vault review s8 built. The product scores through the judge, so the first rationalised large design will exceed the 20 s call budget. **Fix:** bucket panels by a rounded chord signature, fit a candidate only within its bucket and its neighbours, and fit lazily (only candidates that can still win a step).

### 5. Low to medium (product). The off-axis crown remedy names a radius that leads to another refusal on multi-arc crowns

A two-arc crown with arc 2's centre 12.6 mm off is refused with "set arc 2 radius_m 2.631 to centre it" (`chain-275-m126` over stdio, R 2.75; the R 5 case says 4.811). Applying exactly that radius gives a new refusal, "crown not one arc centred on the axis: no sagitta", because arc 2 then differs from arc 1 by 119 mm in radius (`crown/remedy.mjs`). When the arc centres are within 12.5 mm but their heights differ (3.2 and −12.0 mm, `crown/msg.mjs`), the refusal says only "no sagitta … lower the crown", naming neither the failing test nor a value. This is the same lack of a usable number that review s8 raised for single arcs. **Fix:** before naming a remedy, re-run the gate on the remedied profile. For a chain, name one arc from the ring joint to the apex with the centring radius (or arc 1's radius and the joint point on that circle), and state which of the three tests (centre, radius spread, centre height) failed and by how much.

### 6. Low (product, carried). frame_set and panels_set report different crown numbers for the same refusal

This is s8 finding 6, which the fs-fix9 hand-off states is untouched. I did not re-measure it.

## The crown factor attacked

The brute force in `crown/search.mjs` builds chains from a foot on a sphere of radius R to its apex, with one or two joints inside the 0.7112 m ring. It computes arc centres itself; they agree with the product's `segmentsOf` to 0.0000 mm. It measures on 4,001 stations over [0, r]:
- the true departure of the omitted crown above the ring;
- its gap to the axis-centred sphere of the first omitted arc's radius through the ring point, which is the quantity the derivation bounds.

Admission is decided by my own replica of the three tests. That replica agreed with `buildDoc` on all 20 boundary designs in `crown/confirm.mjs` (granted exactly when built, apart from one unrelated rafter-crowding refusal at R 20).

| k | Worst gap over 60,000 random chains per cell, then 40,000 hill-climb steps (t = 5 mm) |
|---|---|
| 2.4 | 3.00 mm (R 2.75, two arcs); 0.92 mm at R 9.083; 0.16 mm at R 50 |
| 2.5 | **3.52 mm (0.70 t, R 2.75, two arcs, offsets 4.1 and −12.5 mm)**; three arcs 3.11 mm; 1.87 mm at R 5; 0.99 mm at R 9.083; 0.45 mm at R 20; 0.18 mm at R 50 |
| 2.6 | 3.46 mm before climbing (R 2.75) |

The 5.24 mm bound in the hand-off is not approached: no chain admitted at 2.5 came within 1.4 mm of t. The bound stacks worst cases that the centre-height test excludes. At 12.4 mm against 12.6 mm, product and judge agree on both sides of the axis at R 2.75, 5 and 9.083:
- The −12.4 mm chains build and score crown-cap 1. Over stdio, `chain-275-m124` is 0.9966 accepted and `chain-5-m124` is 0.9962.
- The −12.6 mm chains are refused at `frame_set`.

Departure is measured, not taken from the bound, so no accepted flat cap departs more than s + t. I recommend keeping k = 2.5 and recording the brute-force figure beside the bound.

## Judge gaps (the product emits no rationalisation records yet)

- Findings 1, 2 and 4 concern rows that the product does not yet exercise. They must be closed before fs-rationalise builds against the contract, or the product will be written to the gaps.
- Unmatched borders are not counted as unmeasured (1b). T-junctions are not measured at all (the hand-off says so).
- `panel-formable` is n/a for cold-bent panels without grids (finding 2), so cold-bend strain on revolves is unjudged.
- The preview reader (finding 3). No product preview was caught lying: the four reference previews and the two crown exports pass according to the fs-judge10 hand-off, and my dome-r73 export was not run through it.

## What I could not verify

- The full selftest, the lint, the product tests and the stage suites. The product tests write outside my permitted folders, and the brief limits heavy runs.
- Any preview page in a browser. Every browser claim rests on the HTML and CSS specifications and default stylesheets. The `<ruby>` and `<small>` shrinkage and blob navigation are the least certain.
- The greedy cover's time beyond 400 panels (extrapolated), and on product geometry (the product emits no moulds).
- The fs-judge9 and fs-judge10 focused-mutation figures. I ran no mutation copies.
- Whether `data:` stylesheets load from a `file://` preview in every browser (A25).
- Structural adequacy of any design.

## Side effects of this review

I wrote only `review/s9-validator.md` and files under `.agent-work/review-s9/` (12 MB). check-run wrote `judge/.scratch/selftest-fast.json` and `.agent-work/judge-preview-fixture/`, and both were moved to `.agent-work/review-s9/trash/side-effects/`. The empty `judge/.scratch/` folder remains. Every stdio server I started was killed after its case, and none is running. `git status` shows no tracked change other than this report.
