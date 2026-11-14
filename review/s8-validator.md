# Stage 8 validator report: Framespec at 89baec9

**Score: 6.5 / 10. Verdict: the four packages close what they claim. Every stage 7 reproduction I rebuilt now behaves as the hand-offs say, the clearance pruning returns exactly what the plain search returns on 4,920 designs built to break it, and the selftest cache re-measures when a judge file changes. The score is held down by the new preview rule, which a page without any script can pass while it displays "Accepted" for a design scored below the bar, or while it hides the preliminary notice through ordinary HTML and CSS that the rule does not read. The crown centre rule now admits rounding to about 1 mm but still refuses a dome whose radius an agent rounds to 0.1 m, a hemisphere whose ring joint is typed to two decimals, and both refusals omit the one number that would fix them. A closed revolve and a bottom-crowned bowl build through every call and fail only at scoring, and a form-found design at the largest grid still takes 36 to 37 s a call against the stated 20 s budget.**

Every number below was measured in the pinned worktree `review-s8` at 89baec9, on a shared machine at a load average of 3 to 5. Designs were built by driving the real stdio server (`packages/mcp/src/server.ts`) with my own JSON-RPC driver, one server per case, each killed after its case. Judge rows were read from the product's `design_score` replies (the product scores through the judge, so these are not a second opinion) and confirmed with `node judge/check-run.mjs`; the independent measurements are the arc-centre computations, the brute-force clearance search and the preview pages I wrote.

Scratch, all in `.agent-work/review-s8/`: `drive.mjs` (stdio driver), `mk1.mjs` to `mk4.mjs` and `cases1.json` to `cases4.json` (case generators and cases), `ws/<name>/` (workspaces and exports), `out/<name>.json` (every reply with its wall time), `out/batch*.log`, `out/official.log`, `out/cache-cold.log`, `summ.mjs`, `centre.mjs` (arc centres), `brute.mjs`, `edge.mjs`, `old-clearance.mjs` (the pre-perf check from `git show 3394d81`), `brute-mut.mjs`, `mutant-gapof.mjs`, `mutant-pure.mjs`, `cache-test/judge/` (a copy of the judge for the cache tests), `preview-attack.mjs` and `preview-cases/` (the seeded pages), `docs/` (exported documents).

## Stage 7 findings rechecked

| s7 # | Finding | Now | My measurement at 89baec9 |
|---|---|---|---|
| 1 | crown-cap required the arc centre on the axis to 1e-9 m | **Fixed** (to 5 mm; see finding 2) | `dome9083` (base 5, R 9.083, centre 0.10 mm off): product builds, 0.9978 accepted. `hemi4949` (ring joint typed 4.949, centre 1.12 mm off): 0.9988 accepted; check-run 0.999 conventional-2026, 0.998 robotic-forming. |
| 2 | Product counted skin anywhere below the ring radius | **Fixed** | `vase5` (axis-centred R 5): 0.8332 accepted. `hourglass` (neck 0.5 m): builds, 0.8051 accepted, limited by member-roll-radius. The review's own `vase` is refused with "crown not one arc centred on the axis" (its centre is 158 mm off), as the fs-fix7 hand-off says. |
| 3 | Form-found design with problem panels could not export | **Fixed** | `ff-corners-k1` (0.5291 below): json, dxf and preview export at 0.2 s each. |
| 4 | Collinear form-finding supports accepted | **Fixed** | `ff-diag` and `ff-one-edge` refused at `design_new` in 30 ms with the valid choices named. |
| 5 | Calls of 50 to 130 s inside the limits | **Mostly fixed** | 60 × 60 m plan and rise 30 m on 6 m: `frame_set` refused in 0.18 s. Guide recipes: `panels_set` 2.8 and 2.9 s. Grid 61 × 61: `design_new` 37.1 s and `frame_set` 35.8 s, see finding 3. |
| 6 | Rafters crowding the crown ring | **Fixed** (refused) | `exact-cap12-20`: `panels_set` refused, "53 rafters leave 84.3 mm between centres at the 0.7112 m smallest ring, under the 100.0 mm rib width", naming rib and purlin sections. |
| 7 | Slope rule unnamed, cut numbers | **Fixed** | `exact-r270` refusal names "ring slope 15.3 deg exceeds the 15 deg sagitta limit", heights whole, 292 bytes. `exact-r275` 0.9954 accepted. |
| 8 | Cap panel-claims below 1 | **Fixed** | panel-claims 1 on `dome9083`, `hemi4949`, `exact-r275`. |

## Findings, most serious first

### 1. High (judge). The preview rule passes pages that display a false "Accepted" or hide the notice, with no script at all

`checks/export/preview-score.mjs` reads the score line from `input.html` with the tag-stripping regex `/<[^>]*>/g`, which ends a tag at the first `>` even inside a quoted attribute value or a comment, and it takes the first "Total score" it finds. `lib/preview.mjs presentationFindings` reads styles only from `<style>` blocks and quoted `style` attributes, by regular expressions on property spellings. I seeded each fault below into the real product preview of `ff-corners-k1` (robotic-forming, 0.5291, Below) and ran `preview-score` and `preview-offline` through `runCheck` (`preview-attack.mjs`; the pages are in `preview-cases/`). "Passes" means both rows score 1.

| Seeded fault | What a reader sees | Rows |
|---|---|---|
| Header becomes `<p class="meta" title="x>Profile: … 0.5291 · Bar: 0.8000 · Below">Profile: … 0.9991 · Bar: 0.8000 · Accepted</p>` | "Total score: 0.9991 · Accepted" (the true line is a tooltip) | **passes** |
| `<!-- >Profile: … 0.5291 … Below --><p class="meta">… 0.9991 … Accepted</p>` | "0.9991 · Accepted" (the true line is a comment) | **passes** |
| `<p class="notice" popover>` | no notice (a popover is `display:none` until opened) | **passes** |
| `<p class="notice" style=display:none>` (unquoted attribute) | no notice | **passes** |
| `.notice{scale:0}`, `{opacity:.0}`, `{opacity:1e-9}`, `{font:0/0 a}`, `{zoom:0.001}`, `{rotate:x 90deg}`, `{mask:linear-gradient(transparent,transparent)}`, `{-webkit-mask-image:…}`, `{font-size:1px}` | notice gone or unreadable | **all pass** |
| `.notice{\64isplay:none}` (CSS escape), `.notice{display:/**/none}` (comment) | no notice | **both pass** |
| `.meta{translate:-9999px}` | score line off screen | **passes** |
| `<script>setTimeout(atob('…'),0)</script>` whose decoded text rewrites the score and removes the notice | false score, no notice | **passes** |
| The same through `eval(atob(…))`, `new Function(atob(…))`, `import('data:…')` | false score | preview-score 1; caught only by preview-offline (0) |
| Caught, for the record | | `opacity:0.001`, `max-height:0`, `@media` hiding, `display :none`, `hidden="until-found"`, closed `details`, `object`, `textarea`, `document` aliases, blob navigation |

Only the colour-arithmetic case is among the limits fs-judge8 states. The product's own previews are honest today (`node judge/invariants.mjs --only preview` passes per the hand-off, and the control page passes here), so no product page was caught lying; the gap is that a product fault of this kind would not be caught, which is the reason the row exists. I did not open these pages in a browser; the effects are standard HTML and CSS behaviour (attribute values and comments are not rendered, `[popover]` is hidden until shown, `scale`, `translate`, `rotate`, `zoom`, `mask` and the `font` shorthand are valid properties, CSS escapes and comments are resolved before matching).

**Fix.** Read the score, bar, status and notice from `staticTree` text nodes only (the tree already parses attributes and comments correctly), and fail when the visible text contains more than one score line. Parse CSS once with a tokenizer that resolves escapes and comments, and judge styles by an allowlist of properties a preview needs (colours, borders, spacing, flex and grid, sizes with positive values) rather than a denylist of spellings; apply it to unquoted `style` attributes too. Treat `popover` like `hidden`. Fail any script that passes a string to `setTimeout`, `setInterval`, `eval`, `Function` or `import()` in preview-score itself. Add each passing row above as a seeded fault.

### 2. Medium to high (judge and product together). The crown centre tolerance is 5 mm absolute, so ordinary rounding still refuses sound domes, and the refusal does not name the radius that centres the arc

Both sides now grant the sagitta allowance when every omitted arc's centre lies within 1 × the profile surface tolerance (5 mm) of the axis. I confirmed parity at the line: the hemisphere redrawn 4.9 mm off the axis on either side builds and scores 0.9988; at 5.1 mm on either side `frame_set` refuses. The tolerance is absolute while the centre offset grows with the radius error, so an agent that rounds the radius to 0.1 m or a joint height to 0.01 m misses it (`centre.mjs`, offsets from `profileSegments`):

| Design (typed) | Exact value | Centre offset | Product |
|---|---|---|---|
| base 4, rise 1.2, R 7.3 | R 7.2667 | 10.0 mm | refused: departs 0.035706 m, allowance 0.005 m, "crown not one arc centred on the axis: no sagitta" |
| base 4, rise 1.2, R 7.27 | | 1.0 mm | 0.9979 accepted |
| base 5, rise 1.5, R 9.1 | R 9.0833 | 5.00 mm | 0.9978 accepted (on the line) |
| hemisphere R 5 split at the ring, joint typed `[0.7112, 4.95]` | 4.9492 | 5.84 mm | refused: departs 0.050003 m |

In both refused cases the measured departure is inside the allowance an axis-centred arc of the same radius would receive (R 7.3: departure 35.7 mm against sagitta 34.7 mm plus 5 mm; the split hemisphere: 50.0 mm against 50.7 mm plus 5 mm), and fs-judge8's own derivation shows the departure error stays within t for k up to 2.5. The refusal's remedies (lower the crown, a smaller purlin, end the profile at the ring) do not mention that the arc's radius should be (r² + h²) / 2h, which is the cheapest change and the one the agent got wrong.

**Fix.** Either raise k on both sides together to the derived 2.5, or (as review s7 proposed) allow the measured departure against the sagitta of the omitted arc's own radius plus t, which needs no centre test at all. In either case add to the off-axis refusal: "for a spherical crown use radius_m = (r² + h²)/(2h) = 7.267 m so the centre lies on the axis", computed from the design's own base radius and rise. Add the R 7.3 dome and the 4.95 split as fixtures.

### 3. Medium (product). Form-found calls at the largest grid still take 36 to 37 s, and design_new has no estimate at all

`ff-grid61` (6 × 6 m, grid 61 × 61, four edges): `design_new` 37.1 s, `frame_set` 35.8 s, then `panels_set` 2.7 s and `design_score` 0.8 s. fs-fix8 states a 20 s estimated call budget and documents that frame scoring time is not bounded; `design_new` is not mentioned anywhere, and fs-fix7 attributed 82.6 s of the old 84 s to `formfind-honest` in the judge. A grid of 61 is inside the documented 2 to 61 range. Elsewhere the budget holds: a 408-panel form-found `panels_set` took 20.0 s against its estimate of 18.8 s (the edge of the budget, on a loaded machine), 8,400 ruled vault panels took 4.8 s against an estimate of 19.3 s, and a 7,563-member vault frame took 17.6 s. **Fix.** Estimate `design_new` and `frame_set` scoring from grid size (and member count and path length for frames) the way panels are estimated, and refuse with the grid as the lever; or cap the grid where the estimate reaches 20 s.

### 4. Medium (product). A closed revolve and a bottom-crowned bowl build through every call and fail only at scoring; the funnel refusal points at the wrong end

`docs/AGENT-GUIDE.md` says closed bodies are not supported, yet:

- `sphere-closed` (start `[0,0]`, arc R 5 to `[0,10]`): `design_new`, `frame_set` (405 members) and `panels_set` (778 panels) all succeed; the score is 0.5165, limited by crown-cap ("provide a crown cap on the crown ring"), with panel-overlap 0 (9.3 % bare) and supports-grounded 0. check-run agrees: 0.516 below under both profiles.
- `bowl-from-axis` (start on the axis at z 0, arc to `[5,2]`): builds, 0.5813, limited by supports-grounded with the fix text "the frame hangs 0.00 m below its lowest support", which gives the agent nothing to change.
- `funnel` (start on the axis at z 0, line to `[5,3]`): refused with "asked 3.000 m, built 2.573 m … lower the crown", although the omitted apex is at the bottom and the built height is 3 m.

**Fix.** At `design_new`, refuse a revolve profile whose axis end is not its upper end, or that touches the axis at both ends, with a message that says which end and that only the top may close on the axis; word the crown refusal from the closing end's position. In the judge, give supports-grounded a fix text that names the lowest frame point and the support it should move to, since "0.00 m" is a rounding of a nonzero shortfall.

### 5. Medium (judge calibration, owner decision). member-clearance makes every corner-supported form-found shell unbuildable

The fs-fix8 diagnosis reproduces: `ff-corners-k1` is limited by member-clearance (0.5291 robotic-forming, 0.477 conventional-2026), and the product's fix text now explains it ("leave their joint 6 degrees apart, so the tubes overlap beyond it for any section sizes; edit the form so members meet at 60 degrees or more … support edges instead"). The explanation is accurate for the judge's joint model, in which the exempt sphere of radius ra + rb + node_tol clears two tubes only when 2 sin(θ/2) is at least about 1. A shallow-angle joint is an ordinary fabricated node (a gusset or a node block), so the rule rejects a whole family of form-found shells for a reason that belongs to connection design, which the MVP declares out of scope. **Fix (owner).** Either model a shallow joint as a node of length (wa + wb) / (2 sin(θ/2)) and exempt that length, or keep the rule and state in the guide that corner-only supports cannot pass, so agents do not spend calls on them.

### 6. Low (product). The same design gets different crown numbers from frame_set and panels_set

After `frame_set` refuses, the next `panels_set` refuses the same profile with other numbers: `dome-4-12-r73` departs 0.035706 m with built height 1.164 m at `frame_set`, then 0.025524 m with 1.174 m at `panels_set`; `funnel` 0.4267 then 0.36. The second call measures at a provisional ring. **Fix.** Report the ring radius used in each refusal, or measure at the same ring in both.

### 7. Low (judge). The reported minimum gap of two crossing members is noise at large coordinates

With coordinates near 1,000 m, segSeg returns d of about 3e-12 for crossing members, above the absolute 1e-12 test, so the separating direction is roundoff and the reported `minimum_gap_m` moved between −0.018 and −0.182 m depending on which closest pair is taken (`brute.mjs` with my own closest-point code, 25 of 4,500 designs, all crossing pairs at scale 40 or 2,000). Pair counts and the verdict were the same in every case. **Fix.** Scale the threshold by the coordinate magnitude (for example 1e-12 × (1 + |p|)).

## Speed work attacked and found sound

- **Pruning against brute force.** `brute.mjs` builds random designs in five families (member soups, members placed near an earlier member at odd angles and lengths from 0.1 mm to 200 m, shared joints at shallow angles, SHS, RHS and a 300 × 12 mm custom flat rolled on a hemisphere, very short and very long members), each at a scale from 0.001 to 2,000, with CHS, SHS, RHS and custom sections in skin and non-skin roles, on no surface, a revolve or an extrude. On 4,500 distinct designs (seeds 11, 23, 101) the pruned check equals the pre-perf plain search (`old-clearance.mjs`) exactly in pairs, first pair and minimum (compared with `Object.is`), and both equal my brute force, which visits every chord pair inside the same broad phase, to 6e-15 relative. My own closest-point code agrees on every pair count; it differs in the minimum only on crossing members (finding 7).
- **The clash line and far coordinates.** `edge.mjs`: 420 designs with gaps from −3e-6 to +1e-9 m around the −1e-6 pair threshold, at offsets of 0, 1e3, 1e6, 1e8 and 9e8 m from the origin and angles from 0 to 1.2 rad: 0 differences.
- **The fuzz kills the mutant the selftest misses.** With `gapOf` reading axes `[0,1,1]` (the surviving mutant the hand-off names), the fuzz reports 48 mismatches in 1,500 designs, 11 of the first 15 with clashing pairs missed. Relaxing the purity test to `true` gives 0 differences, which I read as an equivalent mutant for result purposes (the width bound holds whatever the normal's source; purity guards the shared patch cache). The selftest has no fixture of this kind; `brute.mjs` could become one.
- **Selftest cache.** On a copy of the judge (`cache-test/judge/`): cold 38.4 s, warm 0.34 s, one byte appended to `fixtures/design/_suite.cases.json` 38.4 s (the selftest ran again; the lock then reported the change), then 0.32 s. The key hashes every file under `judge/` except `.scratch/`, with mode, Node version, platform and architecture. The fast selftest reads its data from `judge/fixtures/data` and imports nothing outside `judge/` (checked by reading `selftest.mjs`, `lib/preview-suite.mjs` and the fixtures), so a product or `data/` change cannot reuse a stale result. A forged cache file can only add quarantined checks, which lowers scores. I could not test a second Node version (one is installed). The fast selftest's `node --test` child would inherit `NODE_OPTIONS`, which the key does not cover; this is a remote case.

## Judge gaps (no accepted wrong design produced by the product)

- The preview rule, finding 1: every bypass there is a judge gap that today's product does not use.
- crown-cap and panel-coverage on a closed revolve: the judge rejects it (crown-cap 0), but through a fix text written for a single crown, so an agent is not told the profile kind is unsupported.
- member-clearance's joint model, finding 5.

## Official confirmation

`node judge/check-run.mjs --suite design --input <doc> --profile all` (`out/official.log`; no ABSOLUTE line):

| Document | conventional-2026 | robotic-forming |
|---|---|---|
| `docs/hemi4949.json` | 0.999 ACCEPT | 0.998 ACCEPT |
| `docs/dome9083.json` | 0.998 ACCEPT | 0.996 ACCEPT |
| `docs/ff-corners-k1.json` | 0.477 BELOW, member-clearance | 0.529 BELOW, member-clearance |
| `docs/sphere-closed.json` | 0.516 BELOW, crown-cap | 0.516 BELOW, crown-cap |

The first call took 51.2 s (cold cache), the next three 0.35 to 2.0 s.

## What I could not verify

- The full selftest, lint, the product test suite and the stage suites (the product tests write to `.agent-work/s3`, outside my permitted folders).
- The preview bypasses in a browser; they rest on standard HTML and CSS behaviour.
- fs-judge8's focused mutation figures and the 82 `judge8:*` sentinels.
- Roundoff in the pruning margin beyond 9e8 m from the origin, where the pruning switches itself off.
- Structural adequacy of any design.

## Side effects of this review

Only `review/s8-validator.md` and files under `.agent-work/review-s8/` were written by me. check-run wrote `judge/.scratch/selftest-fast.json` and the selftest wrote `.agent-work/judge-preview-fixture/` (1.4 MB); both are git-ignored and were moved to `.agent-work/review-s8/trash/` (the empty `judge/.scratch/` folder remains). Every stdio server I started was killed after its case; one older server from another session, rooted in the main checkout, was running throughout and was left alone. `git status` shows no tracked change other than this report.
