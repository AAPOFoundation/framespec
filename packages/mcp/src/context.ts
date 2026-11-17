import { fileURLToPath } from 'node:url';
import { loadContext } from '../../../judge/lib/api.mjs';

export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const context = (profile: string) => loadContext({ root, profile });
export const scope = 'fabrication only; not a strength check';
