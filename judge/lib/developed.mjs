// A radial edge at half-angle h moves inward by d=j/2 parallel to itself.
// Its intersection with radius R has angular inset asin(d/R), not d/mean(R).
// In bisector coordinates x(R)=sqrt(R²-d²)sin(h)-d cos(h),
// y(R)=sqrt(R²-d²)cos(h)+d sin(h). For h<=pi/2 the extrema
// are +/-x(b), y(a), and b, where a=a0+d, b=b0-d.
export function developedBox(geometry, joint) {
  if (!geometry.sector) return geometry.box.map(x => Math.max(0, x - joint));
  const s = geometry.sector, d = joint / 2, a = s.inner_radius_m + d, b = s.outer_radius_m - d, h = s.angle_deg * Math.PI / 360;
  if (b <= a || h <= 0 || b * Math.sin(h) <= d) return [0, 0];
  const x = Math.sqrt(b*b-d*d) * Math.sin(h) - d*Math.cos(h);
  // If the inner arc is consumed, the two offset lines meet on the bisector.
  const y = a * Math.sin(h) > d ? Math.sqrt(a*a-d*d)*Math.cos(h)+d*Math.sin(h) : d/Math.sin(h);
  return [2*x, b-y].sort((x, y) => x-y);
}
