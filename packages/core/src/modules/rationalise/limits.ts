import type { Process } from './types.ts';

/**
 * Rationalisation limits, read from the profile's own `rationalise` block (data/profiles/<id>.json), which judge/thresholds.json
 * repeats under rationalise.profiles.<id> and which the judge reads first. Every figure there carries a source and verified: false;
 * a node is `{ value, source, verified }` or a bare value. A profile with no block is not rationalised.
 */
export const PROVENANCE = { source: 'data/profiles/<id>.json rationalise block: placeholders (glass practice for kink and divergence, Eigensatz et al. 2010); no fabricator confirmed', verified: false };
export type Envelope = { length_m: number; width_m: number; depth_m: number; allowance_m: number };
export type Limits = {
  processes: Process[]; min_family: number; mould_fit_m: number; margin_share: number | null; kink_deg: number; divergence_m: number; wall_angle_deg: number;
  strain: Partial<Record<Process, number>>; envelope: Partial<Record<Process, Envelope>>;
};
/** The greedy cover's costs: one mould costs 1 and each panel it forms 0.1 (judge/RATIONALISE-CONTRACT.md, the judge's own figures). */
export const GREEDY = { mould_cost: 1, panel_cost: 0.1 };
const value = (node: unknown): unknown => (node && typeof node === 'object' && 'value' in node ? (node as { value: unknown }).value : node);
const figures = (node: unknown): Record<string, unknown> => Object.fromEntries(Object.entries((node ?? {}) as Record<string, unknown>).map(([k, x]) => [k, value(x)]));
const finite = (x: unknown, what: string): number => {
  if (typeof x !== 'number' || !Number.isFinite(x)) throw new Error(`profile.rationalise.${what}: expected a number, got ${JSON.stringify(x)}`);
  return x;
};
/** The limits in a profile's `rationalise` block, or null when the profile has none. */
export function limitsOf(profile: { rationalise?: unknown } | undefined): Limits | null {
  const own = profile?.rationalise as Record<string, unknown> | undefined;
  if (!own || typeof own !== 'object') return null;
  const processes = own.processes;
  if (!Array.isArray(processes) || !processes.every(p => typeof p === 'string')) throw new Error('profile.rationalise.processes: expected a list of process names');
  const margin = value(own.mould_margin_share);
  return {
    processes: processes as Process[], min_family: finite(value(own.min_family), 'min_family'), mould_fit_m: finite(value(own.mould_fit_m), 'mould_fit_m'),
    margin_share: margin === null || margin === undefined ? null : finite(margin, 'mould_margin_share'),
    kink_deg: finite(value(own.kink_deg), 'kink_deg'), divergence_m: finite(value(own.divergence_m), 'divergence_m'),
    wall_angle_deg: processes.includes('robotic') ? finite(value(own.wall_angle_deg), 'wall_angle_deg') : Infinity,
    strain: Object.fromEntries(Object.entries(figures(own.strain)).map(([k, x]) => [k, finite(x, `strain.${k}`)])),
    envelope: Object.fromEntries(Object.entries((own.envelope ?? {}) as Record<string, unknown>).map(([k, e]) => {
      const f = figures(e); return [k, { length_m: finite(f.length_m, `envelope.${k}.length_m`), width_m: finite(f.width_m, `envelope.${k}.width_m`),
        depth_m: finite(f.depth_m, `envelope.${k}.depth_m`), allowance_m: finite(f.allowance_m ?? 0, `envelope.${k}.allowance_m`) }];
    })),
  };
}
