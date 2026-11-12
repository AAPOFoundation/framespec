import { closeSync, constants, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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
    refuse(tool, 'workspace', 'path leaves the workspace', 'use a file inside designs');
  }
  let current = root;
  for (const part of ['', ...rel.split(sep)]) {
    current = join(current, part);
    const info = stat(current);
    if (info && ((!info.isDirectory() && !info.isFile()) || (info.isFile() && info.nlink > 1))) {
      refuse(tool, 'workspace', 'linked or special path refused', 'use ordinary directories and unlinked files inside designs');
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
    if (!info.isFile() || info.nlink !== 1) refuse(tool, 'workspace', 'linked or special file refused', 'use an ordinary unlinked file');
    ftruncateSync(fd, 0);
    writeFileSync(fd, data);
  } finally { closeSync(fd); }
}
export function designs(workspace: string, tool: string): string[] {
  const folder = inside(workspace, 'designs', tool);
  if (!stat(folder)) return [];
  return readdirSync(folder, { withFileTypes: true }).filter(e => e.isDirectory() && idPattern.test(e.name))
    .filter(e => !!stat(inside(workspace, join('designs', e.name, 'state.json'), tool))).map(e => e.name).sort();
}
export function openDesign(workspace: string, tool: string, requested?: string): Spec {
  const all = designs(workspace, tool);
  if (requested === undefined && all.length !== 1) {
    refuse(tool, 'design', all.length ? `several designs: ${all.join(', ')}` : 'no designs: []',
      all.length ? `use design: ${all.slice(0, 4).join(', ')}` : 'call design_new first');
  }
  const id = requested ?? all[0];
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
export function writeExports(workspace: string, id: string, out: string, files: ExportFile[]) {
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
  return files.map(file => {
    const path = join(folder, file.name);
    write(workspace, path, file.content, tool);
    return { path, bytes: Buffer.byteLength(file.content), sha256: createHash('sha256').update(file.content).digest('hex') };
  });
}
