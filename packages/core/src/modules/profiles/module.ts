import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Profile } from '../../model.ts';

let dataDir = fileURLToPath(new URL('../../../../../data/', import.meta.url));
function setDataDir(dir: string): void { dataDir = resolve(dir); }
function list(): string[] {
  return readdirSync(join(dataDir, 'profiles')).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)).sort();
}
function get(id: string): Profile {
  const ids = list();
  if (!ids.includes(id)) throw new Error(`profile: "${id}" is unknown; use one of ${ids.join(', ')}`);
  const profile: Profile = JSON.parse(readFileSync(join(dataDir, 'profiles', id + '.json'), 'utf8'));
  if (profile.id !== id) throw new Error(`profile: "${id}" has mismatched id "${profile.id}"`);
  return profile;
}

export default { id: 'profiles', kind: 'profiles', version: 1, api: { list, get, setDataDir } };
