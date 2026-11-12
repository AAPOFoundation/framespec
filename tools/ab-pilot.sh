#!/bin/sh
set -eu
# FS_AB_AGENT is a trusted shell command accepting Codex exec flags and JSONL events.
# The server has no --log option; metrics below come from completed transcript tools.
exec node --input-type=module -e "$(cat <<'JS'
import { spawnSync } from 'node:child_process';
import { closeSync, cpSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
const fail = message => { throw Error(message); };
try {
  const [script, taskId, variant, run, ...options] = process.argv.slice(1), root = realpathSync(resolve(dirname(script), '..'));
  const slug = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value);
  if (!slug(taskId) || !['A', 'B'].includes(variant) || !slug(run))
    fail('usage: tools/ab-pilot.sh <task-id> <A|B> <run-name> [--model <name>] [--dry-run]');
  let model, dry = false;
  for (let i = 0; i < options.length; i++) {
    if (options[i] === '--dry-run' && !dry) dry = true;
    else if (options[i] === '--model' && model === undefined && options[i + 1] && !options[i + 1].startsWith('--')) model = options[++i];
    else fail('unknown, repeated or incomplete option: ' + options[i]);
  }
  const tasks = JSON.parse(readFileSync(join(root, 'judge/ab/tasks.json'), 'utf8')).tasks;
  const task = tasks.find(t => t.id === taskId); if (!task) fail('unknown task: ' + taskId);
  const folder = join(root, '.agent-work/ab', taskId, variant, run), ws = join(folder, 'ws');
  const recorded = join(root, 'judge/ab/recorded', taskId, variant, run), transcript = join(folder, 'transcript.jsonl');
  const prompt = readFileSync(join(root, `tools/ab-prompt-${variant.toLowerCase()}.md`), 'utf8').trimEnd() + '\n\n' + task.prompt + '\n';
  const agent = process.env.FS_AB_AGENT || 'codex exec';
  const mcp = variant === 'B' ? `mcp_servers={framespec={command="node",args=${JSON.stringify([
    join(root, 'packages/mcp/src/server.ts'), '--workspace', ws])},cwd=${JSON.stringify(root)}}` : 'mcp_servers={}';
  const args = ['--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-C', ws, '-c', mcp,
    ...(model === undefined ? [] : ['--model', model]), '-'];
  const recordArgs = (design, calls, bytes, wall) => [join(root, 'judge/ab.mjs'), 'record', '--task', taskId, '--variant', variant,
    '--run', run, '--design', design, '--calls', String(calls), '--bytes', String(bytes), '--wall-ms', String(wall), '--model', model ?? 'agent-default'];
  const quote = text => "'" + text.replaceAll("'", "'\\''") + "'";
  if (dry) {
    console.log('PROMPT\n' + prompt + 'AGENT\n' + agent + ' ' + args.map(quote).join(' ') + ' < ' + quote(join(folder, 'prompt.md')));
    const design = variant === 'A' ? join(ws, 'design.json') : join(ws, 'designs/*/exports/*/design.json');
    console.log('RECORD\nnode ' + recordArgs(design, '<calls>', '<bytes>', '<wall-ms>').map(quote).join(' '));
    console.log('METRICS\nagent transcript: completed tool items; UTF-8 response payload bytes; wall time around agent execution.');
    process.exit(0);
  }
  const stat = path => { try { return lstatSync(path); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
  if (stat(folder) || stat(recorded)) fail('run already exists; choose a fresh run-name');
  if (variant === 'A' && (!stat(join(root, 'data'))?.isDirectory() || !stat(join(root, 'docs/DESIGN-DOC.md'))?.isFile()))
    fail('variant A requires data/ and docs/DESIGN-DOC.md (merge fs-guide before the live pilot)');
  // Reject linked ancestors, and reserve the run with an exclusive mkdir. Failed runs stay for inspection.
  let parent = root;
  for (const part of ['.agent-work', 'ab', taskId, variant]) {
    parent = join(parent, part); if (!stat(parent)) mkdirSync(parent);
    if (!stat(parent).isDirectory()) fail('workspace ancestor is not an ordinary directory: ' + parent);
  }
  mkdirSync(folder); mkdirSync(ws);
  if (variant === 'A') { cpSync(join(root, 'data'), join(ws, 'data'), { recursive: true }); cpSync(join(root, 'docs/DESIGN-DOC.md'), join(ws, 'DESIGN-DOC.md')); }
  writeFileSync(join(folder, 'prompt.md'), prompt, { flag: 'wx' });
  const fds = [openSync(join(folder, 'prompt.md'), 'r'), openSync(transcript, 'wx'), openSync(join(folder, 'stderr.log'), 'wx')];
  const start = process.hrtime.bigint();
  const result = spawnSync('/bin/sh', ['-c', agent + ' "$@"', 'fs-ab-agent', ...args], { cwd: ws, stdio: fds });
  const wall_ms = Number((process.hrtime.bigint() - start) / 1000000n); fds.forEach(closeSync);
  if (result.error || result.status !== 0) fail('agent failed; retained logs at ' + folder);
  // METRICS_BEGIN: supported Codex JSONL terminal tool items; count each id once, including failures.
  function metrics(text) {
    const seen = new Set(); let calls = 0, output_bytes = 0, complete = false;
    for (const line of text.split('\n').filter(line => line.trim())) {
      const event = JSON.parse(line); if (event.type === 'turn.completed') complete = true;
      if (['error', 'turn.failed'].includes(event.type)) fail('failed agent turn in transcript');
      if (event.type !== 'item.completed') continue;
      const item = event.item, type = item?.type;
      if (['agent_message', 'reasoning', 'todo_list', 'plan'].includes(type)) continue;
      if (!item?.id || seen.has(item.id)) fail('missing or duplicate completed tool id');
      let payload;
      if (type === 'mcp_tool_call') payload = item.result ?? item.error;
      else if (type === 'command_execution') payload = item.aggregated_output;
      else if (type === 'file_change') payload = item.changes;
      else if (type === 'web_search') payload = item.action ?? item.query;
      else fail('unsupported completed transcript item: ' + type);
      if (payload === undefined || payload === null) fail('missing tool response payload: ' + item.id);
      seen.add(item.id); calls++; output_bytes += Buffer.byteLength(typeof payload === 'string' ? payload : JSON.stringify(payload));
    }
    if (!complete || !calls) fail('transcript has no completed turn or tool calls');
    return { calls, output_bytes, metrics_source: 'agent-transcript',
      calls_definition: 'completed tool items (all tool kinds, including failures), once per id',
      bytes_definition: 'UTF-8 payload: MCP result/error JSON, command output, file changes JSON, or web action/query; excludes event envelope' };
  }
  // METRICS_END
  const measured = metrics(readFileSync(transcript, 'utf8'));
  const dirs = path => stat(path)?.isDirectory() ? readdirSync(path).sort().filter(n => stat(join(path, n))?.isDirectory()) : [];
  const designs = variant === 'A' ? [join(ws, 'design.json')] : dirs(join(ws, 'designs')).flatMap(id =>
    dirs(join(ws, 'designs', id, 'exports')).map(out => join(ws, 'designs', id, 'exports', out, 'design.json'))).filter(p => stat(p)?.isFile());
  if (designs.length !== 1 || !stat(designs[0])?.isFile()) fail('expected exactly one design.json; retain one final export');
  JSON.parse(readFileSync(designs[0], 'utf8'));
  const meta = { ...measured, wall_ms, model: model ?? 'agent-default', model_source: model === undefined ? 'agent default (unresolved)' : 'explicit --model',
    synthetic: false, task: taskId, variant, run, transcript, agent_command: agent };
  writeFileSync(join(folder, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  const filed = spawnSync(process.execPath, recordArgs(designs[0], measured.calls, measured.output_bytes, wall_ms), { cwd: root, stdio: 'inherit' });
  if (filed.error || filed.status !== 0) fail('record failed; retained workspace and metrics at ' + folder);
  const metaPath = join(recorded, 'meta.json');
  writeFileSync(metaPath, JSON.stringify({ ...JSON.parse(readFileSync(metaPath, 'utf8')), ...meta }, null, 2) + '\n');
} catch (error) { console.error('ab-pilot: ' + error.message); process.exitCode = 2; }
JS
)" -- "$0" "$@"
