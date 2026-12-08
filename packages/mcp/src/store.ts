import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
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
let tempSeq = 0;
function write(workspace: string, path: string, data: string | Uint8Array, tool: string): void {
  const target = inside(workspace, path, tool);
  const dir = dirname(target), tag = createHash('sha256').update(path).digest('hex').slice(0, 8);
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);
  let temp = '', fd = -1;
  for (let tries = 0; tries < 16; tries++) {
    temp = join(dir, `.tmp-${basename(target).slice(0, 24)}-${tag}-${++tempSeq}`);
    try { fd = openSync(temp, flags, 0o600); break; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  }
  if (fd < 0) refuse(tool, tool === 'design_export' ? 'out' : tool === 'design_new' ? 'name' : 'design', 'unable to allocate temp file', 'retry the write');
  let closed = false, renamed = false;
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1) refuse(tool, tool === 'design_export' ? 'out' : tool === 'design_new' ? 'name' : 'design', 'linked or special file refused', 'use an ordinary unlinked file');
    writeFileSync(fd, data);
    closeSync(fd); closed = true;
    inside(workspace, path, tool);
    renameSync(temp, target); renamed = true;
  } finally {
    if (!closed) closeSync(fd);
    if (!renamed) try { unlinkSync(temp); } catch { /* ignore cleanup error */ }
  }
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
  const spec = JSON.parse(readFileSync(inside(workspace, join('designs', id, 'state.json'), tool), 'utf8'));
  if (spec?.id !== id) refuse(tool, 'design', 'stored id does not match its folder', 'use design_new with replace true to rebuild this design');
  return spec;
}
export function saveDesign(workspace: string, tool: string, spec: Spec): void {
  name(spec.id, tool, 'name');
  const data = canonical(spec);
  directory(workspace, join('designs', spec.id), tool);
  write(workspace, join('designs', spec.id, 'state.json'), data, tool);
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
    let previous: string | undefined;
    if (existing.includes('design.json')) {
      try { previous = JSON.parse(readFileSync(inside(workspace, jsonPath, tool), 'utf8')).spec_hash; }
      catch { previous = undefined; }
    }
    for (const filename of existing) {
      const from = join(folder, filename), target = inside(workspace, from, tool);
      if (!stat(target)?.isFile()) refuse(tool, 'out', 'latest contains a directory', 'use a plain export folder');
      const text = /\.(json|csv|dxf|svg|html|nc1|stp|txt|md)$/i.test(filename) ? readFileSync(target, 'utf8') : '';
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
    return { path: path.replaceAll(sep, '/'), bytes: Buffer.byteLength(file.content), sha256: createHash('sha256').update(file.content).digest('hex') };
  });
}
