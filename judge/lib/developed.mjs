// Cut dimensions, independently derived from the nominal geometry (never from the scheduled sector or developed box).
// A joint j removes j/2 from each circular boundary and j at the mean sector radius: a'=a+j/2, b'=b-j/2,
// phi'=phi-j/((a+b)/2). In axes symmetric about the sector bisector the extrema are
// x=+-b' sin(phi'/2), y_min=a' cos(phi'/2), y_max=b'. Thus the box is 2b' sin(phi'/2) by b'-a' cos(phi'/2).
// Insetting and bounding do not commute. For a=1.25, b=3.75, phi=pi/10, j=.01 this is
// 1.1568962383088595 by 2.5050609614036063 m. area_m2 remains the nominal surface coverage, as for other panel kinds.
export function developedBox(geometry, joint) {
  if (!geometry.sector) return geometry.box.map(x => Math.max(0, x - joint));
  const s = geometry.sector, a = s.inner_radius_m + joint / 2, b = s.outer_radius_m - joint / 2;
  const phi = s.angle_deg * Math.PI / 180 - 2 * joint / (s.inner_radius_m + s.outer_radius_m);
  if (b <= a || phi <= 0) return [0, 0]; // a joint that consumes the piece cannot substantiate positive dimensions
  return [2 * b * Math.sin(phi / 2), b - a * Math.cos(phi / 2)].sort((x, y) => x - y);
}
