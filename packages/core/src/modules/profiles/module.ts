import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Profile } from '../../model.ts';

let dataDir = resolve(fileURLToPath(new URL('../../../../../data/', import.meta.url)));
type DataDirectory = { getDataDir(): string; setDataDir(dir: string): void };
let directory: DataDirectory | undefined;
function setDataDir(dir: string): void {
  if (directory) directory.setDataDir(dir);
  else dataDir = resolve(dir);
}
function getDataDir(): string { return directory ? directory.getDataDir() : dataDir; }
function list(): string[] {
  return readdirSync(join(getDataDir(), 'profiles')).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)).sort();
}
function get(id: string): Profile {
  const ids = list();
  if (!ids.includes(id)) throw new Error(`profile: "${id}" is unknown; use one of ${ids.join(', ')}`);
  const profile: Profile = JSON.parse(readFileSync(join(getDataDir(), 'profiles', id + '.json'), 'utf8'));
  if (profile.id !== id) throw new Error(`profile: "${id}" has mismatched id "${profile.id}"`);
  return profile;
}

export default { id: 'profiles', kind: 'profiles', version: 1, requires: ['catalog'],
  init(get: (id: string) => { api?: unknown }) {
    const api = get('catalog').api as DataDirectory;
    if (!api?.getDataDir || !api?.setDataDir) throw new Error('profiles.init: catalog directory API is missing; supply catalog through init(get)');
    directory = api;
  }, api: { list, get, setDataDir, getDataDir } };
