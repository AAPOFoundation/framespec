// probes.mjs: finds the functions the oracles call. The product exposes them from each module descriptor
// (packages/core/src/modules/<id>/module.ts, default export { id, kind, init?(get), probes? }); the judge reads the
// descriptors directly, so it does not depend on the product's registry. With no product present it falls back to the stub.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JUDGE } from './api.mjs';
export async function loadProbes(root, stub = join(JUDGE, 'stub', 'probe.mjs')) {
  const dir = join(root, 'packages', 'core', 'src', 'modules'), modules = new Map(), faults = [];
  if (existsSync(dir)) for (const name of readdirSync(dir).sort()) {
    const file = join(dir, name, 'module.ts'); if (!existsSync(file)) continue;
    try { const m = (await import(pathToFileURL(file).href)).default; modules.set(m.id, m); } catch (error) { faults.push(`${name}: ${error.message.slice(0, 120)}`); }
  }
  if (!modules.size && !faults.length) return { probes: (await import(pathToFileURL(stub).href)).probes, source: 'stub', modules: [], faults };
  const get = id => { const m = modules.get(id); if (!m) throw Error(`module ${id} is not present`); return m; };
  for (const m of modules.values()) try { m.init?.(get); } catch (error) { faults.push(`${m.id}.init: ${error.message.slice(0, 120)}`); }
  return { probes: Object.assign({}, ...[...modules.values()].map(m => m.probes ?? {})), source: 'product', modules: [...modules.keys()], faults };
}
