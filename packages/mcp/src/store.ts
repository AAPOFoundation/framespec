import { closeSync, constants, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { canonical } from '../../core/src/model.ts';
import type { Spec } from '../../core/src/model.ts';
import { refuse } from './validate.ts';

const idPattern = /^[a-z][a-z0-9-]{0,39}$/;
function name(value: string, tool: string, arg: string): void {
  if (typeof value !== 'string' || !idPattern.test(value)) refuse(tool, arg, 'invalid design name', 'use a-z followed by a-z, 0-9 or hyphens, at most 40 characters');
}
function stat(path: string) {
  try { return lstatSync(path); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; return undefined; }
}
/** Check every existing component; links inside the workspace never grant access elsewhere. */
function inside(workspace: string, path: string, tool: string): string {
  const root = resolve(workspace), target = resolve(root, path), rel = relative(root, target);
  if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
    refuse(tool, tool === 'design_export' ? 'out' : tool === 'design_new' ? 'name' : 'design', 'path leaves the workspace', 'use a file inside designs');
  }
  let current = root;
  for (const part of ['', ...rel.split(sep)]) {
    current = join(current, part);
    const info = stat(current);
    if (info && ((!info.isDirectory() && !info.isFile()) || (info.isFile() && info.nlink > 1))) {
      refuse(tool, tool === 'design_export' ? 'out' : tool === 'design_new' ? 'name' : 'design', `linked or special path refused: ${relative(root, current) || '.'}`, 'use ordinary directories and unlinked files inside designs');
    }
  }
  return target;
}
function directory(workspace: string, path: string, tool: string): string {
  const target = inside(workspace, path, tool);
  mkdirSync(target, { recursive: true });
  inside(workspace, path, tool);
  return target;
}
function write(workspace: string, path: string, data: string | Uint8Array, tool: string): void {
  const target = inside(workspace, path, tool);
  const fd = openSync(target, constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1) refuse(tool, tool === 'design_export' ? 'out' : tool === 'design_new' ? 'name' : 'design', 'linked or special file refused', 'use an ordinary unlinked file');
    ftruncateSync(fd, 0);
    writeFileSync(fd, data);
  } finally { closeSync(fd); }
}
export function designs(workspace: string, tool: string): string[] {
  const folder = inside(workspace, 'designs', tool);
  if (!stat(folder)) return [];
  return readdirSync(folder, { withFileTypes: true }).filter(e => e.isDirectory() && idPattern.test(e.name))
    .filter(e => !!stat(join(folder, e.name, 'state.json'))).map(e => e.name).sort();
}
export function openDesign(workspace: string, tool: string, requested?: string): Spec {
  const all = designs(workspace, tool);
  if (requested === undefined && all.length !== 1) {
    refuse(tool, 'design', all.length ? `several designs: ${all.join(', ')}` : 'no designs: []',
      all.length ? `use design: ${all.slice(0, 4).join(', ')}` : 'call design_new first');
  }
  const id = requested ?? all[0]!;
  name(id, tool, 'design');
  if (!all.includes(id)) refuse(tool, 'design', 'design does not exist', `use ${all.join(', ') || 'design_new first'}`);
  const { brief_only: _briefOnly, ...spec } = JSON.parse(readFileSync(inside(workspace, join('designs', id, 'state.json'), tool), 'utf8'));
  if (spec?.id !== id) refuse(tool, 'design', 'stored id does not match its folder', 'use design_new with replace true to rebuild this design');
  return spec;
}
/** Storage-only ownership: hand edits and legacy states keep their existing steering behaviour. */
export function briefOnly(workspace: string, tool: string, id: string): boolean {
  return JSON.parse(readFileSync(inside(workspace, join('designs', id, 'state.json'), tool), 'utf8')).brief_only === true;
}
export function saveDesign(workspace: string, tool: string, spec: Spec): void {
  name(spec.id, tool, 'name');
  const path = join('designs', spec.id, 'state.json');
  const generated = tool === 'brief_set' && (!stat(inside(workspace, path, tool)) || briefOnly(workspace, tool, spec.id));
  // Only a successful commit writes ownership; it never enters the exported spec or its hash.
  const data = canonical({ ...spec, ...(generated ? { brief_only: true } : {}) });
  directory(workspace, join('designs', spec.id), tool);
  write(workspace, path, data, tool);
}
export type ExportFile = { name: string; content: string | Uint8Array };
export function writeExports(workspace: string, id: string, out: string, files: ExportFile[], hash?: string) {
  const tool = 'design_export';
  name(id, tool, 'design');
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(out)) refuse(tool, 'out', 'invalid folder name', 'use latest or a lowercase name of at most 40 characters');
  const folder = join('designs', id, 'exports', out), seen = new Set<string>();
  // Preflight the complete manifest before writing any export.
  for (const file of files) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(file.name) || seen.has(file.name) ||
      !(typeof file.content === 'string' || file.content instanceof Uint8Array)) {
      refuse(tool, 'format', 'invalid export manifest', 'use json or an exporter returning unique, plain filenames');
    }
    seen.add(file.name);
    inside(workspace, join(folder, file.name), tool);
  }
  directory(workspace, folder, tool);
  if (hash && out === 'latest') {
    const moves: { from: string; to: string }[] = [], destinations = new Map<string, string>();
    const existing = readdirSync(inside(workspace, folder, tool));
    const jsonPath = join(folder, 'design.json');
    const previous = existing.includes('design.json') ? JSON.parse(readFileSync(inside(workspace, jsonPath, tool), 'utf8')).spec_hash : undefined;
    for (const filename of existing) {
      const from = join(folder, filename), target = inside(workspace, from, tool);
      if (!stat(target)?.isFile()) refuse(tool, 'out', 'latest contains a directory', 'use a plain export folder');
      const text = readFileSync(target, 'utf8');
      const oldHash = /spec_hash["' :]+([a-f0-9]{16,64})/.exec(text)?.[1] ?? previous ?? 'unknown';
      if (oldHash === hash) continue;
      if (!destinations.has(oldHash)) {
        const base = join('designs', id, 'exports', `stale-${oldHash.slice(0, 8)}`);
        let destination = base, index = 2;
        while (stat(inside(workspace, destination, tool))) destination = `${base}-${index++}`;
        destinations.set(oldHash, destination);
      }
      const to = join(destinations.get(oldHash)!, filename);
      inside(workspace, to, tool); moves.push({ from, to });
    }
    for (const destination of destinations.values()) directory(workspace, destination, tool);
    for (const move of moves) renameSync(inside(workspace, move.from, tool), inside(workspace, move.to, tool));
  }
  return files.map(file => {
    const path = join(folder, file.name);
    write(workspace, path, file.content, tool);
    return { path, bytes: Buffer.byteLength(file.content), sha256: createHash('sha256').update(file.content).digest('hex') };
  });
}
