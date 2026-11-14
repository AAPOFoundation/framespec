import type { Process } from './types.ts';

/**
 * Per-profile rationalisation limits. They mirror judge/thresholds.json `rationalise.profiles` (fs-judge9): every figure is a
 * placeholder with verified: false, and the product reads them from here until data/profiles carries them. A profile not listed
 * is held to the default one, as the judge does. The surface tolerance is not here: it comes from the profile's cladding limits.
 */
export const PROVENANCE = { source: 'placeholders mirrored from judge/thresholds.json rationalise.profiles (glass practice for kink and divergence, Eigensatz et al. 2010); no fabricator confirmed', verified: false };
export type Limits = {
  processes: Process[]; min_family: number; mould_fit_m: number; margin_share: number | null; kink_deg: number; divergence_m: number; wall_angle_deg: number;
  strain: Partial<Record<Process, number>>; envelope: Partial<Record<Process, { length_m: number; width_m: number; depth_m: number; allowance_m: number }>>;
};
const envelope = { flat: { length_m: 4, width_m: 2, depth_m: 0.05, allowance_m: 0 }, 'cold-bent': { length_m: 4, width_m: 2, depth_m: 0.3, allowance_m: 0 },
  moulded: { length_m: 4, width_m: 2, depth_m: 0.6, allowance_m: 0.15 } };
const shared = { mould_fit_m: 0.003, kink_deg: 3, divergence_m: 0.006, wall_angle_deg: 60 };
export const LIMITS: Record<string, Limits> = {
  'conventional-2026': { ...shared, processes: ['flat', 'cold-bent', 'moulded'], min_family: 2, margin_share: 0.1,
    strain: { 'cold-bent': 0.002, moulded: 0.05 }, envelope },
  'robotic-forming': { ...shared, processes: ['flat', 'cold-bent', 'moulded', 'robotic'], min_family: 1, margin_share: null,
    strain: { 'cold-bent': 0.002, moulded: 0.05, robotic: 0.1 }, envelope: { ...envelope, robotic: { length_m: 3.7, width_m: 1.8, depth_m: 0.6, allowance_m: 0.05 } } },
};
export const DEFAULT_PROFILE = 'conventional-2026';
/** The greedy cover's costs (judge/thresholds.json rationalise.greedy): one mould costs 1 and each panel it forms 0.1. */
export const GREEDY = { mould_cost: 1, panel_cost: 0.1 };
export const limitsOf = (id: string | undefined): Limits => LIMITS[id ?? ''] ?? LIMITS[DEFAULT_PROFILE]!;
