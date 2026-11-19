// pilot/cases.mjs: the pilot instrument's known-goods and seeded faults (fs-judge37; architect-plan.md section 7, wave A),
// as selftest rows. Each case is a scripted transcript (pilot/scripted.mjs) whose figures are worked by hand below; a row is
// ok when pilot/metrics.mjs reads exactly those figures. A seeded fault is pinned on the measured figure (a 30 s call, 12
// calls, a 6 KB reply, no export), never on a budget: no budget is locked, so none is read here.
import { createHash } from 'node:crypto';
import { baseline, median, parseListing, percentile, readTranscript } from './metrics.mjs';
import { FOUR, REAL, TWELVE, scriptedTranscript } from './scripted.mjs';

const near = (a, b) => a != null && Math.abs(a - b) < 1e-6;
const tokens = { input: 13, cache_creation: 9000, cache_read: 60000, output: 2500 }, TOTAL = 71513;
const swap = (turns, tool, change) => turns.map(turn => turn.map(c => (c.name.endsWith(`framespec__${tool}`) ? { ...c, ...change } : c)));
// The four-call known-good, as worked by hand: 4 calls, every one Framespec, none refused; tool time 40 - 38.8 = 1.2 s, the
// first call's gap unknown (no stamped event before it) and every later gap (2.5, 2, 1.5 s) over 1.2 s, so every bound is
// 1.2 s; replies 1100, 1000, 1200, 800 B (median 1050); 71,513 tokens; the export present and accepted.
const fourOk = r => r.calls === 4 && r.framespec_calls === 4 && r.errors === 0 && near(r.tool_s, 1.2) && near(r.max_call_s, 1.2) && r.per_call[0].gap_s === null
  && r.max_reply_bytes === 1200 && r.median_reply_bytes === 1050 && r.tokens?.total === TOTAL && r.export.present && r.export.accepted === 'yes' && r.faults.length === 0;

export function pilotCases() {
  const read = (turns, o) => readTranscript(scriptedTranscript(turns, { tokens, ...o })), rows = [];
  const row = (name, kind, ok, score) => rows.push({ check: 'pilot:metrics', case: name, kind, score: score ?? (kind === 'good' ? +ok : +!ok), ok });
  row('scripted-four-call-transcript', 'good', fourOk(read(FOUR())));
  // A 30 s gap that is the model's turn, not the call's: the run spent 0.8 s outside the model, so no call is over 0.8 s.
  const slowTurn = read(swap(FOUR(), 'frame_set', { after_s: 30 }), { wall_s: 70, api_s: 69.2 });
  row('slow-model-turn-is-not-a-slow-call', 'good', near(slowTurn.max_call_s, 0.8) && near(slowTurn.per_call[1].gap_s, 30) && slowTurn.faults.length === 0);
  // The real shape: 8 calls (ToolSearch, a batch of two catalogue calls, a refused design_new, the four), 7 of them
  // Framespec, 1 refused; the refusal's 37-byte string is a reply; the batch's second gap is 0.2 s, under the 1.2 s total.
  const real = read(REAL());
  row('real-shape-transcript', 'good', real.calls === 8 && real.framespec_calls === 7 && real.errors === 1 && real.per_call[1].bound_s === 0.2 && real.per_call[2].bytes === 37
    && real.max_reply_bytes === 1200 && real.export.present && real.faults.length === 0);
  // Seeded: frame_set takes 30 s (gap 30 s, tool time 30.5 s): its bound is 30 s. The run's largest bound is 30.5 s, on
  // design_new, whose gap is unknown, so the run total bounds it; panels_set and design_export keep their 2 and 1.5 s gaps.
  const slow = read(swap(FOUR(), 'frame_set', { after_s: 30 }), { wall_s: 70, api_s: 39.5 });
  row('a-30-s-call', 'bad', near(slow.per_call[1].bound_s, 30) && near(slow.max_call_s, 30.5) && near(slow.tool_s, 30.5) && near(slow.per_call[2].bound_s, 2) && near(slow.per_call[3].bound_s, 1.5), slow.per_call[1].bound_s);
  const twelve = read(TWELVE());
  row('12-calls', 'bad', twelve.calls === 12 && twelve.framespec_calls === 11 && twelve.export.present, twelve.calls);
  const big = read(swap(FOUR(), 'panels_set', { bytes: 6144 }));
  row('a-6-kb-reply', 'bad', big.max_reply_bytes === 6144 && big.per_call[2].bytes === 6144 && big.median_reply_bytes === 1050, big.max_reply_bytes);
  // No export, three ways: the last call is design_score; the export is refused; the export writes a schedule, no design.json.
  const noExport = read(swap(FOUR(), 'design_export', { name: 'mcp__framespec__design_score' }));
  row('no-export', 'bad', noExport.calls === 4 && !noExport.export.present, +noExport.export.present);
  const refused = read(swap(FOUR(), 'design_export', { error: true, text: 'design_export.format: refused' }));
  row('export-refused', 'bad', refused.errors === 1 && !refused.export.present, +refused.export.present);
  const schedule = read(swap(FOUR(), 'design_export', { exportFiles: ['schedule.csv'] }));
  row('export-without-a-design-document', 'bad', !schedule.export.present, +schedule.export.present);
  // A transcript cut short: no result event reads tokens and time as missing (null), never 0; a call with no result is a fault.
  const cut = read(FOUR(), { result: false });
  row('no-result-event', 'bad', cut.tokens === null && cut.tool_s === null && cut.wall_s === null && cut.faults.some(f => /no result event/.test(f)));
  const hung = read(swap(FOUR(), 'design_export', { unanswered: true }));
  row('call-without-a-result', 'bad', hung.calls === 4 && hung.unanswered.length === 1 && hung.faults.some(f => /has no result/.test(f)) && !hung.export.present);
  // The export on disk, read through a stand-in reader: the reply's sha256 matches the bytes (good), differs, or no file.
  const sha = createHash('sha256').update('DOC').digest('hex'), withSha = swap(FOUR(), 'design_export', { sha256: sha });
  const disk = bytes => readTranscript(scriptedTranscript(withSha, { tokens }), { workspace: 'ws', readFile: p => (p === 'ws/designs/scripted/exports/latest/design.json' ? bytes : null) }).export.on_disk;
  row('export-on-disk-by-sha256', 'good', disk(Buffer.from('DOC')) === true);
  row('export-on-disk-differs', 'bad', disk(Buffer.from('OTHER')) === false);
  row('export-not-on-disk', 'bad', disk(null) === false);
  // Nearest rank on 1..10 shuffled: p95 at rank ceil(9.5) = 10 is 10, p50 at rank 5 is 5; the median of ten is (5 + 6) / 2.
  // On 1..18 (the pilot's count of runs) p95 is at rank ceil(17.1) = 18, the largest: below 20 values p95 is the maximum.
  const ten = [5, 1, 4, 2, 3, 9, 8, 7, 6, 10], eighteen = Array.from({ length: 18 }, (_, k) => 18 - k);
  row('percentile-nearest-rank', 'good', percentile(ten, 95) === 10 && percentile(ten, 50) === 5 && percentile(ten, 100) === 10 && median(ten) === 5.5 && median([3, 1, 2]) === 2
    && percentile([], 50) === null && percentile(eighteen, 95) === 18 && percentile(eighteen, 90) === 17 && median(eighteen) === 9.5);
  // A baseline over a scripted listing: run a (four calls, ACCEPT), run b (the real shape, 8 calls, 1 refused, BELOW though
  // its export reply says yes), run c (twelve calls, ACCEPT). Calls per accepted design (4 + 8 + 12) / 2 = 12, Framespec
  // (4 + 7 + 11) / 2 = 11; tokens 3 x 71,513 / 2 = 107,269.5, rounded 107,270; 22 Framespec calls timed; the listing's
  // counts agree on all three; the product's own verdict agrees on two.
  const runs = { a: scriptedTranscript(FOUR(), { tokens }), b: scriptedTranscript(REAL(), { tokens }), c: scriptedTranscript(TWELVE(), { tokens }) }, reader = dir => ({ run: dir, ...readTranscript(runs[dir]) });
  const listing = (ca = 4) => `vault run1 vault B model=m rc=0 wall=40s calls=${ca} errors=0 | design:x: 0.950 >= bar 0.800 ACCEPT (mean 0.950) | a\nshell run1 shell B model=m rc=0 wall=40s calls=8 errors=1 | design:y: 0.500 < bar 0.800 BELOW (mean 0.833 x factor 0.60) | b\ncage run1 cage B model=m rc=0 wall=40s calls=12 errors=0 | design:z: 0.950 >= bar 0.800 ACCEPT (mean 0.950) | c\nPILOT-DONE\n`;
  const b = baseline(parseListing(listing()), reader);
  row('baseline-over-a-listing', 'good', b.runs === 3 && b.accepted === 2 && b.below.join() === 'b' && b.listing_agrees === 3 && b.reply_agrees === 2 && b.calls_per_accepted_design.all_runs === 12
    && b.framespec_calls_per_accepted_design.all_runs === 11 && b.tokens_per_accepted_design.all_runs === 107270 && b.export_present === 3 && b.call_bound_s.n === 22 && b.call_bound_s.max === 1.2
    && b.reply_bytes.all.max === 1400 && b.reply_bytes.by_tool.design_score.max === 1400 && b.faults.length === 0);
  row('listing-count-disagrees', 'bad', baseline(parseListing(listing(7)), reader).listing_agrees === 2);
  return rows;
}
