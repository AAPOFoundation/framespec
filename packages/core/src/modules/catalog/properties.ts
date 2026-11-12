import type { SectionDimensions } from '../../model.ts';

export type SectionProperties = {
  area_mm2: number;
  ix_mm4: number;
  iy_mm4: number;
  zx_mm3: number;
  depth_mm: number;
  mass_kg_m: number;
};
export const families = ['SHS', 'RHS', 'CHS', 'I'] as const;

function positive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`catalog: ${name} must be finite and positive`);
}

/** A rounded solid rectangle: remove four corner squares and restore quarter discs. */
function roundedRectangle(b_mm: number, d_mm: number, r_mm: number) {
  const area_mm2 = b_mm * d_mm - (4 - Math.PI) * r_mm ** 2;
  const inertia = (width_mm: number, depth_mm: number): number => {
    const square_mm4 = r_mm ** 4 / 12 + r_mm ** 2 * (depth_mm / 2 - r_mm / 2) ** 2;
    const disc_mm4 = (Math.PI / 16 - 4 / (9 * Math.PI)) * r_mm ** 4 +
      Math.PI * r_mm ** 2 / 4 * (depth_mm / 2 - r_mm + 4 * r_mm / (3 * Math.PI)) ** 2;
    return width_mm * depth_mm ** 3 / 12 - 4 * (square_mm4 - disc_mm4);
  };
  return { area_mm2, ix_mm4: inertia(b_mm, d_mm), iy_mm4: inertia(d_mm, b_mm) };
}

export function sectionProperties(dims: SectionDimensions, density_kg_m3: number): SectionProperties {
  positive(density_kg_m3, 'steel.density_kg_m3');
  let area_mm2: number, ix_mm4: number, iy_mm4: number, depth_mm: number;
  switch (dims.family) {
    case 'SHS':
    case 'RHS': {
      const { b_mm, d_mm, t_mm, r_out_mm = 0 } = dims;
      positive(b_mm, 'b_mm'); positive(d_mm, 'd_mm'); positive(t_mm, 't_mm');
      if (2 * t_mm >= Math.min(b_mm, d_mm)) throw new Error('catalog: t_mm leaves no hollow interior');
      if (dims.family === 'SHS' && b_mm !== d_mm) throw new Error('catalog: SHS b_mm must equal d_mm');
      if (!Number.isFinite(r_out_mm) || r_out_mm < 0 || 2 * r_out_mm > Math.min(b_mm, d_mm)) {
        throw new Error('catalog: r_out_mm must fit within the section');
      }
      const outer = roundedRectangle(b_mm, d_mm, r_out_mm);
      const inner = roundedRectangle(b_mm - 2 * t_mm, d_mm - 2 * t_mm, Math.max(0, r_out_mm - t_mm));
      area_mm2 = outer.area_mm2 - inner.area_mm2;
      ix_mm4 = outer.ix_mm4 - inner.ix_mm4;
      iy_mm4 = outer.iy_mm4 - inner.iy_mm4;
      depth_mm = d_mm;
      break;
    }
    case 'CHS': {
      const { od_mm, t_mm } = dims;
      positive(od_mm, 'od_mm'); positive(t_mm, 't_mm');
      if (2 * t_mm >= od_mm) throw new Error('catalog: t_mm leaves no hollow interior');
      const inside_mm = od_mm - 2 * t_mm;
      area_mm2 = Math.PI / 4 * (od_mm ** 2 - inside_mm ** 2);
      ix_mm4 = iy_mm4 = Math.PI / 64 * (od_mm ** 4 - inside_mm ** 4);
      depth_mm = od_mm;
      break;
    }
    case 'I': {
      const { d_mm, bf_mm, tf_mm, tw_mm } = dims;
      positive(d_mm, 'd_mm'); positive(bf_mm, 'bf_mm'); positive(tf_mm, 'tf_mm'); positive(tw_mm, 'tw_mm');
      if (2 * tf_mm >= d_mm || tw_mm >= bf_mm) throw new Error('catalog: I flanges and web must fit within the section');
      const web_depth_mm = d_mm - 2 * tf_mm;
      area_mm2 = 2 * bf_mm * tf_mm + web_depth_mm * tw_mm;
      ix_mm4 = (bf_mm * d_mm ** 3 - (bf_mm - tw_mm) * web_depth_mm ** 3) / 12;
      iy_mm4 = (2 * tf_mm * bf_mm ** 3 + web_depth_mm * tw_mm ** 3) / 12;
      depth_mm = d_mm;
      break;
    }
    default: throw new Error(`catalog: unsupported section family; use one of ${families.join(', ')}`);
  }
  return { area_mm2, ix_mm4, iy_mm4, zx_mm3: ix_mm4 / (depth_mm / 2), depth_mm, mass_kg_m: area_mm2 * 1e-6 * density_kg_m3 };
}
