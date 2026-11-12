// section.mjs: the judge's own section properties, from dimensions alone, in closed form.
// It shares no code with the product's catalogue module; oracles.json pins both against literals and a raster integration.
// Units: mm, mm2, mm4, mm3; mass in kg/m at the density passed in (kg/m3).

// A rectangle b x d with corner radius r: area and second moment about the horizontal centroidal axis.
// Each corner removes a square r x r less a quarter disc. Quarter disc: area pi r^2/4, centroid 4r/(3 pi) from the
// circle centre, own second moment (pi/16 - 4/(9 pi)) r^4.
export function roundedRect(b, d, r) {
  const q = Math.PI / 4, k = Math.PI / 16 - 4 / (9 * Math.PI);
  const area = b * d - (4 - Math.PI) * r * r;
  const square = r ** 4 / 12 + r * r * (d / 2 - r / 2) ** 2;
  const quarter = k * r ** 4 + q * r * r * (d / 2 - r + 4 * r / (3 * Math.PI)) ** 2;
  return { area, ix: b * d ** 3 / 12 - 4 * (square - quarter) };
}

export function sectionProps(s, density = 7850) {
  let area, ix, iy, depth;
  if (s.family === 'CHS') {
    const D = s.od_mm, d = D - 2 * s.t_mm;
    area = Math.PI / 4 * (D * D - d * d); ix = iy = Math.PI / 64 * (D ** 4 - d ** 4); depth = D;
  } else if (s.family === 'SHS' || s.family === 'RHS') {
    const b = s.b_mm, d = s.d_mm, t = s.t_mm, ro = s.r_out_mm ?? 0, ri = Math.max(0, ro - t);
    const ox = roundedRect(b, d, ro), inx = roundedRect(b - 2 * t, d - 2 * t, ri);
    const oy = roundedRect(d, b, ro), iny = roundedRect(d - 2 * t, b - 2 * t, ri);
    area = ox.area - inx.area; ix = ox.ix - inx.ix; iy = oy.ix - iny.ix; depth = d;
  } else if (s.family === 'I') {   // doubly symmetric, root radii ignored
    const { d_mm: d, bf_mm: b, tf_mm: tf, tw_mm: tw } = s;
    area = 2 * b * tf + (d - 2 * tf) * tw; ix = (b * d ** 3 - (b - tw) * (d - 2 * tf) ** 3) / 12;
    iy = (2 * tf * b ** 3 + (d - 2 * tf) * tw ** 3) / 12; depth = d;
  } else throw Error(`unknown section family ${s.family}`);
  return { area_mm2: area, ix_mm4: ix, iy_mm4: iy, zx_mm3: ix / (depth / 2), depth_mm: depth, mass_kg_m: area * 1e-6 * density };
}
