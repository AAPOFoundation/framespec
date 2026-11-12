import { readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export type Module = {
  id: string;
  kind: string;
  version: number;
  requires?: string[];
  init?(get: (id: string) => Module): void;
  api?: Record<string, any>;
  probes?: Record<string, (inputs: any) => unknown>;
};
export type Registry = { get(id: string): Module; ofKind(kind: string): Module[]; ids(): string[] };

export async function loadModules(dir = fileURLToPath(new URL('./modules/', import.meta.url))): Promise<Registry> {
  const modules = new Map<string, Module>();
  const folders = (await readdir(dir, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  for (const folder of folders) {
    const file = resolve(join(dir, folder, 'module.ts'));
    try {
      if (!(await stat(file)).isFile()) continue;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    const module: Module = (await import(pathToFileURL(file).href)).default;
    if (!module || typeof module.id !== 'string' || !module.id || typeof module.kind !== 'string' ||
        !Number.isInteger(module.version) || module.version < 1) {
      throw new Error(`registry: invalid module in ${folder}`);
    }
    if (modules.has(module.id)) throw new Error(`registry: duplicate module id ${module.id}`);
    modules.set(module.id, module);
  }
  const get = (id: string): Module => {
    const module = modules.get(id);
    if (!module) throw new Error(`registry: module ${id} is not present`);
    return module;
  };
  // Validate the complete set before any init can observe a partial registry.
  for (const module of modules.values()) {
    for (const required of module.requires ?? []) {
      if (!modules.has(required)) throw new Error(`registry: module ${module.id} requires ${required}, which is not present`);
    }
  }
  for (const module of modules.values()) module.init?.(get);
  return {
    get,
    ofKind: kind => [...modules.values()].filter(module => module.kind === kind),
    ids: () => [...modules.keys()],
  };
}
