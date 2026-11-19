// pilot/scripted.mjs: scripted stream-json transcripts in the shape Claude Code writes them (fs-judge37), for the selftest's
// pilot rows. The shape follows the 19 Nov pilot transcripts: system events without timestamps; assistant events without
// timestamps, one content block each, every block of one message repeating its id and usage (output_tokens a streaming
// placeholder of 8); tool results as user events with a timestamp, MCP text as a list of text blocks, a refusal as a plain
// string with is_error; ToolSearch answered with tool_reference blocks; a rate_limit_event; one closing `result` event.
// `after_s` is the time from the previous stamped event to a call's result; `wall_s` and `api_s` set the result event.
const START = Date.parse('2026-11-19T00:00:00.000Z');
const pad = (head, bytes) => { const base = JSON.stringify(head); return bytes <= base.length + 9 ? base : base.slice(0, -1) + `,"pad":"${'x'.repeat(bytes - base.length - 9)}"}`; };
const usage = { input_tokens: 3, cache_creation_input_tokens: 900, cache_read_input_tokens: 9000, output_tokens: 8 };

// A reply of exactly `bytes` UTF-8 bytes (ASCII), shaped like the tool's own reply; design_export lists a design.json.
export function replyText(tool, bytes, { exportFiles = ['design.json', 'preview.html'], accepted = 'yes', sha256 } = {}) {
  const head = tool === 'design_export'
    ? { status: 'frame and panels present', id: 'scripted', files: exportFiles.map(f => ({ path: `designs/scripted/exports/latest/${f}`, bytes: 1000, ...(sha256 ? { sha256 } : {}) })), total: accepted === 'yes' ? 0.95 : 0.5, accepted }
    : { status: 'frame and panels present', id: 'scripted', tool };
  return pad(head, bytes);
}

// turns: [[{ name, bytes, after_s, error, text, exportFiles, accepted, unanswered }, ...], ...]; one inner list is one
// assistant message (a parallel batch when it holds more than one call).
export function scriptedTranscript(turns, { wall_s = 40, api_s = 38.8, result = true, tokens = { input: 13, cache_creation: 9000, cache_read: 60000, output: 2500 } } = {}) {
  const ev = [{ type: 'system', subtype: 'hook_started', session_id: 's' }, { type: 'system', subtype: 'init', tools: [], session_id: 's' }];
  let t = START, k = 0, m = 0;
  for (const turn of turns) {
    const id = `msg_${++m}`, message = content => ({ type: 'assistant', message: { id, type: 'message', role: 'assistant', content: [content], usage }, session_id: 's' });
    ev.push(message({ type: 'thinking', thinking: '' }));
    for (const call of turn) {
      const useId = `toolu_${++k}`, short = call.name.replace(/^.*framespec__/, '');
      ev.push(message({ type: 'tool_use', id: useId, name: call.name, input: {} }));
      if (call.unanswered) continue;
      t += Math.round((call.after_s ?? 1) * 1000);
      const content = call.name === 'ToolSearch' ? [{ type: 'tool_reference', tool_name: 'mcp__framespec__design_new' }]
        : call.error ? (call.text ?? `${short}.design: refused`) : [{ type: 'text', text: call.text ?? replyText(short, call.bytes ?? 1000, call) }];
      ev.push({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: useId, content, ...(call.error ? { is_error: true } : {}) }] }, session_id: 's', timestamp: new Date(t).toISOString() });
    }
    if (m === 1) ev.push({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed' }, session_id: 's' });
  }
  if (result) ev.push({ type: 'result', subtype: 'success', is_error: false, duration_ms: Math.round(wall_s * 1000), duration_api_ms: Math.round(api_s * 1000), num_turns: turns.length + 1,
    usage: { input_tokens: tokens.input, cache_creation_input_tokens: tokens.cache_creation, cache_read_input_tokens: tokens.cache_read, output_tokens: tokens.output } });
  return ev.map(e => JSON.stringify(e)).join('\n') + '\n';
}

const fs = name => `mcp__framespec__${name}`;
// The known-good: four Framespec calls, design_new, frame_set, panels_set, design_export, about 1 KB each, 1.2 s of tool time.
export const FOUR = () => [[{ name: fs('design_new'), bytes: 1100, after_s: 3 }], [{ name: fs('frame_set'), bytes: 1000, after_s: 2.5 }],
  [{ name: fs('panels_set'), bytes: 1200, after_s: 2 }], [{ name: fs('design_export'), bytes: 800, after_s: 1.5 }]];
// The real shape: ToolSearch, a parallel batch of two catalogue calls, a refused design_new, then the four calls.
export const REAL = () => [[{ name: 'ToolSearch', after_s: 2 }], [{ name: fs('catalog_find'), bytes: 700, after_s: 2 }, { name: fs('catalog_find'), bytes: 650, after_s: 0.2 }],
  [{ name: fs('design_new'), error: true, text: 'design_new.surface: refused, scripted', after_s: 4 }], ...FOUR()];
// Twelve calls: ToolSearch, three catalogue calls, design_new, frame_set three times, panels_set twice, design_score, design_export.
export const TWELVE = () => [[{ name: 'ToolSearch', after_s: 2 }], [{ name: fs('catalog_find'), bytes: 700 }, { name: fs('catalog_find'), bytes: 700, after_s: 0.2 }, { name: fs('catalog_find'), bytes: 700, after_s: 0.2 }],
  [{ name: fs('design_new'), bytes: 1100 }], [{ name: fs('frame_set'), bytes: 1000 }], [{ name: fs('frame_set'), bytes: 1000 }], [{ name: fs('frame_set'), bytes: 1000 }],
  [{ name: fs('panels_set'), bytes: 1200 }], [{ name: fs('panels_set'), bytes: 1200 }], [{ name: fs('design_score'), bytes: 1400 }], [{ name: fs('design_export'), bytes: 800 }]];
