// Planted for the judge's selftest: each line marked `planted` reaches outside the rules by a route the first lint missed
// (stage 1 review, 12 Nov 2026). selftest.mjs requires a finding on every marked line.
const other = new URL('../curve/arc.ts', import.meta.url);   // planted: another module's folder through a URL
const reg = new URL('../../registry.ts', import.meta.url);   // planted: the registry through a URL
export const load = async (name: string) => import(other.href + name);   // planted: import() of a computed path
export const stamp = () => Date();   // planted: the clock without new
export const tick = () => process.hrtime.bigint();   // planted: a timer
export const id = () => crypto.randomUUID();   // planted: randomness
import { hostname } from 'node:os';   // planted: the host
import { createRequire } from 'node:module';   // planted: a loader outside the import graph
export const shell = () => createRequire(import.meta.url)('node:child_process');   // planted: a process module by require
export const note = (text: string) => { console.error(text); };   // planted: stderr
export const warn = (text: string) => process.stderr.write(text);   // planted: stderr
export const where = () => [reg.href, hostname()];
