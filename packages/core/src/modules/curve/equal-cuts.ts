/** Invert a sampled arclength table. Parameters remain on the source curve;
 * equal distances replace equal parameters on nonuniform B-spline isolines.
 */
export function equalCuts(points: number[][], count: number): number[] {
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1]! +
    Math.hypot(...points[i]!.map((x, k) => x - points[i - 1]![k]!)));
  const total = cumulative.at(-1)!;
  let j = 1;
  return Array.from({ length: count + 1 }, (_, i) => {
    if (i === 0 || i === count || total === 0) return i / count;
    const target = total * i / count;
    while (j < cumulative.length - 1 && cumulative[j]! < target) j++;
    return (j - 1 + (target - cumulative[j - 1]!) / (cumulative[j]! - cumulative[j - 1]!)) / (points.length - 1);
  });
}
