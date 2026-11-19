#!/usr/bin/env node
// pilot/metrics.mjs: what a pilot run cost the agent, read from its stream-json transcript (fs-judge37; architect-plan.md
// section 5). It measures and reports; it gates nothing. No budget is locked: thresholds.json `pilot.proposed` holds the
// section 5 proposals, unlocked, and no exit code, check row or package total reads them.
//
// Per run: tool calls (unique tool_use ids, every tool, as the pilot listing counts them) and refused calls (is_error);
// Framespec calls (tool names ending framespec__<tool>, plain or plugin-served); each Framespec reply's size in UTF-8 bytes
// of its text; each Framespec call's time; agent tokens and wall time from the `result` event; the export.
//
// Time per call is a BOUND, not a reading. The transcript stamps tool results only, never the assistant's events, so the
// gap from the last stamped event to a result holds the model's own turn as well as the call. Claude Code's `result`
// event gives the run's wall time and API time; their difference is the time spent outside the model, which holds every
// call (on the 19 Nov pilot the gaps inside one parallel batch stayed under it on 17 of 18 runs and passed it by 0.02 s on one). A call's bound is the smaller
// of its gap and that run total; the run total itself is reported as `tool_s`. Neither is the call's own duration.
// Tokens come from the `result` event only: per-message usage is repeated on every content block and its output count is
// a streaming placeholder. A transcript without a `result` event reads tokens and time as missing, never as zero.
// Export: the last design_export reply that is not an error and lists a design.json. With the run's workspace (mcp.json
// `--workspace`, or { workspace }) the file is also read from disk and its sha256 compared with the reply's.
//
// Usage: node pilot/metrics.mjs <run-dir|transcript.jsonl>... [--json]
//        node pilot/metrics.mjs --listing <pilot-*.txt> [--json] [--out <file>]   the baseline over a pilot listing
// Exit:  0 measured; 2 usage fault or a transcript that cannot be read.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRAMESPEC = /(?:^|_)framespec__([a-z_]+)$/;
const r3 = x => (x == null || !Number.isFinite(x) ? x ?? null : Math.round(x * 1000) / 1000);
const bytesOf = content => (typeof content === 'string' ? Buffer.byteLength(content) : Array.isArray(content) ? content.reduce((s, c) => s + (c?.type === 'text' ? Buffer.byteLength(c.text ?? '') : 0), 0) : 0);
const textOf = content => (typeof content === 'string' ? content : Array.isArray(content) ? content.map(c => (c?.type === 'text' ? c.text ?? '' : '')).join('') : '');
// Nearest rank: the p-th percentile of n sorted values is the value at rank ceil(p/100 x n). The median is the mean of the
// two middle values when n is even.
export function percentile(values, p) { const v = values.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? v[Math.max(0, Math.ceil((p / 100) * v.length) - 1)] : null; }
export function median(values) { const v = values.filter(Number.isFinite).sort((a, b) => a - b), n = v.length; return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : null; }
const spread = values => ({ n: values.filter(Number.isFinite).length, median: r3(median(values)), p95: r3(percentile(values, 95)), max: r3(percentile(values, 100)) });

// One transcript, as text. `workspace` (optional) is the run's Framespec workspace, for the export on disk; `readFile`
// (a path to bytes, or null when absent) reads it.
export function readTranscript(text, { workspace, readFile = p => (existsSync(p) ? readFileSync(p) : null) } = {}) {
  const faults = [], calls = new Map(), order = []; let result = null, last = null, n = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue; n++; let e;
    try { e = JSON.parse(line); } catch { faults.push(`line ${n} is not JSON`); continue; }
    const at = e.timestamp ? Date.parse(e.timestamp) / 1000 : null;
    if (e.type === 'result') result = e;
    if (e.type === 'assistant') for (const c of e.message?.content ?? []) if (c?.type === 'tool_use' && !calls.has(c.id)) {
      const m = (c.name ?? '').match(FRAMESPEC); calls.set(c.id, { id: c.id, name: c.name, tool: m ? m[1] : null, batch: e.message?.id ?? null, input: c.input }); order.push(c.id); }
    if (e.type === 'user' && Array.isArray(e.message?.content)) for (const c of e.message.content) if (c?.type === 'tool_result') {
      const call = calls.get(c.tool_use_id);
      if (!call) { faults.push(`result for an unknown call ${c.tool_use_id}`); continue; }
      if (call.answered) { faults.push(`second result for ${c.tool_use_id}`); continue; }
      Object.assign(call, { answered: true, error: c.is_error === true, bytes: bytesOf(c.content), text: textOf(c.content), gap_s: at != null && last != null ? at - last : null }); }
    if (at != null && Number.isFinite(at)) last = at;
  }
  const all = order.map(id => calls.get(id)), unanswered = all.filter(c => !c.answered).map(c => c.id);
  for (const id of unanswered) faults.push(`call ${id} has no result`);
  if (!result) faults.push('no result event: tokens and time are missing');
  const wall_s = result && Number.isFinite(result.duration_ms) ? result.duration_ms / 1000 : null;
  const api_s = result && Number.isFinite(result.duration_api_ms) ? result.duration_api_ms / 1000 : null;
  const tool_s = wall_s != null && api_s != null ? Math.max(0, wall_s - api_s) : null, u = result?.usage;
  const tokens = u ? { input: u.input_tokens ?? 0, cache_creation: u.cache_creation_input_tokens ?? 0, cache_read: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0 } : null;
  if (tokens) tokens.total = tokens.input + tokens.cache_creation + tokens.cache_read + tokens.output;
  const fs = all.filter(c => c.tool && c.answered);
  const per = fs.map(c => ({ tool: c.tool, error: c.error, bytes: c.bytes, gap_s: r3(c.gap_s), bound_s: r3(Math.min(c.gap_s ?? Infinity, tool_s ?? Infinity)) }));
  for (const p of per) if (p.bound_s === Infinity) p.bound_s = null;
  const exportReply = [...fs].reverse().find(c => c.tool === 'design_export' && !c.error && /design\.json/.test(c.text));
  return { calls: all.length, errors: all.filter(c => c.error).length, framespec_calls: fs.length, unanswered, faults, turns: result?.num_turns ?? null,
    wall_s: r3(wall_s), api_s: r3(api_s), tool_s: r3(tool_s), tokens, per_call: per,
    max_call_s: per.length && per.every(p => p.bound_s != null) ? r3(Math.max(...per.map(p => p.bound_s))) : null,
    max_reply_bytes: per.length ? Math.max(...per.map(p => p.bytes)) : null, median_reply_bytes: r3(median(per.map(p => p.bytes))),
    export: exportOf(exportReply, workspace, readFile) };
}

function exportOf(call, workspace, readFile) {
  if (!call) return { present: false, accepted: null, total: null, on_disk: null };
  let reply = null; try { reply = JSON.parse(call.text); } catch { /* a reply that is not JSON still names its file */ }
  const file = reply?.files?.find(f => /design\.json$/.test(f.path ?? '')), out = { present: true, accepted: reply?.accepted ?? null, total: reply?.total ?? null, on_disk: null };
  if (workspace && file) { const buf = readFile(join(workspace, file.path));
    out.on_disk = buf != null && (!file.sha256 || createHash('sha256').update(buf).digest('hex') === file.sha256); }
  return out;
}

// A run folder holds transcript.jsonl and mcp.json; a path to a .jsonl is read alone.
export function readRun(path) {
  const dir = statSync(path).isDirectory() ? path : dirname(path), file = statSync(path).isDirectory() ? join(path, 'transcript.jsonl') : path;
  let workspace; try { const a = Object.values(JSON.parse(readFileSync(join(dir, 'mcp.json'), 'utf8')).mcpServers ?? {})[0]?.args ?? []; const i = a.indexOf('--workspace'); if (i >= 0) workspace = a[i + 1]; } catch { /* no mcp.json: no disk check */ }
  return { run: basename(dir), ...readTranscript(readFileSync(file, 'utf8'), { workspace }) };
}

// A pilot listing line: "<task> run<k> <task> B model=<m> rc=<rc> wall=<s>s calls=<n> errors=<n> | <check-run line> | <dir>".
export function parseListing(text) {
  return text.split('\n').filter(l => / \| /.test(l)).map(l => { const parts = l.split(' | '), head = parts[0], verdict = parts[1] ?? '', dir = parts[parts.length - 1].trim();
    const num = k => { const m = head.match(new RegExp(`\\b${k}=(\\d+)`)); return m ? +m[1] : null; };
    return { task: head.split(' ')[0], dir, calls: num('calls'), errors: num('errors'), wall: num('wall'), accepted: / ACCEPT\b/.test(verdict) ? true : / BELOW\b/.test(verdict) ? false : null, verdict: verdict.trim() }; });
}

// The baseline over a listing: every run's figures, the listing's own counts beside them, and the distributions.
export function baseline(entries, read = readRun) {
  const runs = entries.map(e => { const m = read(e.dir); return { ...m, task: e.task, accepted: e.accepted, verdict: e.verdict, listing: { calls: e.calls, errors: e.errors } }; });
  const ok = runs.filter(r => r.accepted === true), per = runs.flatMap(r => r.per_call), byTool = {};
  for (const p of per) (byTool[p.tool] ??= []).push(p.bytes);
  const sum = (list, f) => list.reduce((s, r) => s + (f(r) ?? 0), 0);
  return {
    runs: runs.length, accepted: ok.length, below: runs.filter(r => r.accepted === false).map(r => r.run),
    listing_agrees: runs.filter(r => r.calls === r.listing.calls && r.errors === r.listing.errors).length,
    reply_agrees: runs.filter(r => r.export.accepted === (r.accepted ? 'yes' : 'no')).length,
    calls_per_accepted_design: { all_runs: r3(sum(runs, r => r.calls) / ok.length), accepted_runs: spread(ok.map(r => r.calls)) },
    framespec_calls_per_accepted_design: { all_runs: r3(sum(runs, r => r.framespec_calls) / ok.length), accepted_runs: spread(ok.map(r => r.framespec_calls)) },
    call_bound_s: spread(per.map(p => p.bound_s)), run_tool_s: spread(runs.map(r => r.tool_s)),
    reply_bytes: { all: spread(per.map(p => p.bytes)), by_tool: Object.fromEntries(Object.entries(byTool).sort().map(([t, v]) => [t, spread(v)])) },
    tokens_per_accepted_design: { all_runs: Math.round(sum(runs, r => r.tokens?.total) / ok.length), accepted_runs: spread(ok.map(r => r.tokens?.total)),
      output: spread(ok.map(r => r.tokens?.output)), cache_read: spread(ok.map(r => r.tokens?.cache_read)), cache_creation: spread(ok.map(r => r.tokens?.cache_creation)) },
    wall_s_accepted_runs: spread(ok.map(r => r.wall_s)),
    export_present: runs.filter(r => r.export.present).length, export_on_disk: runs.filter(r => r.export.on_disk === true).length,
    faults: runs.flatMap(r => r.faults.map(f => `${r.run}: ${f}`)),
    per_run: runs.map(r => ({ run: r.run, task: r.task, accepted: r.accepted, calls: r.calls, errors: r.errors, framespec_calls: r.framespec_calls, wall_s: r.wall_s, tool_s: r.tool_s,
      max_call_s: r.max_call_s, max_reply_bytes: r.max_reply_bytes, median_reply_bytes: r.median_reply_bytes, tokens: r.tokens, export: r.export.present, on_disk: r.export.on_disk })),
  };
}

const line = r => `${r.run}: calls ${r.calls} (framespec ${r.framespec_calls}, refused ${r.errors}); call bound max ${r.max_call_s} s; run tool time ${r.tool_s} s; wall ${r.wall_s} s; `
  + `reply max ${r.max_reply_bytes} B, median ${r.median_reply_bytes} B; tokens ${r.tokens?.total ?? 'missing'}; export ${r.export.present ? 'present' : 'ABSENT'}${r.export.on_disk === false ? ' (not on disk)' : ''}`
  + (r.faults.length ? `; faults: ${r.faults.join('; ')}` : '');

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), json = argv.includes('--json'), li = argv.indexOf('--listing'), oi = argv.indexOf('--out');
  try {
    if (li >= 0) { const b = baseline(parseListing(readFileSync(argv[li + 1], 'utf8')));
      if (oi >= 0) writeFileSync(argv[oi + 1], JSON.stringify({ listing: basename(argv[li + 1]), ...b }, null, 1) + '\n');
      if (json) console.log(JSON.stringify(b)); else { for (const r of b.per_run) console.log(`${r.run} ${r.accepted ? 'ACCEPT' : 'BELOW '} calls ${r.calls} max call ${r.max_call_s} s reply max ${r.max_reply_bytes} B tokens ${r.tokens?.total}`);
        console.log(`pilot: ${b.runs} runs, ${b.accepted} accepted; calls per accepted design ${b.calls_per_accepted_design.all_runs}; call bound median ${b.call_bound_s.median} s, p95 ${b.call_bound_s.p95} s, max ${b.call_bound_s.max} s; reply median ${b.reply_bytes.all.median} B, max ${b.reply_bytes.all.max} B; tokens per accepted design ${b.tokens_per_accepted_design.all_runs}; export ${b.export_present}/${b.runs}; listing agrees ${b.listing_agrees}/${b.runs}`); } }
    else { const paths = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--out'); if (!paths.length) { console.error('metrics: name a run folder or transcript, or --listing <file>'); process.exit(2); }
      const runs = paths.map(readRun); if (json) console.log(JSON.stringify(runs)); else for (const r of runs) console.log(line(r)); }
  } catch (err) { console.error(`metrics: ${err.message}`); process.exit(2); }
}
