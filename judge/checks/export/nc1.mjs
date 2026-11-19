import { close, csv, groups, manifest, nc1, required, row } from './pack/read.mjs';
import { cutLength } from './pack/geometry.mjs';
export default row('nc1', input => {
  const m = manifest(input), types = groups(m.parts.filter(p => p.kind === 'member')), issues = [], seen = new Set();
  const header = csv(required(input, 'bending.csv')).header.find(h => h.startsWith('notice:')) ?? '';
  const exceptions = JSON.parse(header.match(/nc1_omitted: (\[.*?\]); station_mm:/)?.[1] ?? '[]');
  if (!Array.isArray(exceptions)) throw Error('NC1 exceptions must be a list');
  for (const exception of exceptions) {
    const key = 'member:' + exception.mark, p = types.get(key)?.[0];
    if (!p || seen.has(key) || exception.section !== p.material.section || !exception.reason ||
      (['CHS', 'SHS', 'RHS', 'I'].includes(p.geometry.section.family) && p.material.grade)) issues.push(`unjustified NC1 exception: ${exception.mark}`);
    seen.add(key);
  }
  const files = Object.keys(input.files).filter(n => n.toLowerCase().endsWith('.nc1'));
  for (const file of files) {
    const parsed = nc1(input.files[file]), key = 'member:' + parsed.mark, ps = types.get(key);
    if (!ps || seen.has(key)) { issues.push(`unexpected or repeated NC1 type: ${parsed.mark}`); continue; }
    seen.add(key);
    if (parsed.count !== ps.length) issues.push(`NC1 quantity differs: ${parsed.mark}`);
    // One blank describes the first manifest member of its rounded type; match that
    // representative to the file's 0.001 mm precision, then check the whole group below.
    if (!close(parsed.length_mm, cutLength(ps[0]) * 1000, 0.001)) issues.push(`NC1 length differs: ${parsed.mark}`);
    for (const p of ps) {
      const section = p.geometry.section, expectedCode = { CHS: 'RO', SHS: 'M', RHS: 'M', I: 'I' }[section.family];
      if (parsed.profile !== p.material.section || parsed.grade !== p.material.grade || parsed.code !== expectedCode) issues.push(`NC1 profile or grade differs: ${parsed.mark}`);
      if (!close(parsed.length_mm, cutLength(p) * 1000, 1)) issues.push(`NC1 length differs: ${parsed.mark}`);
      const dimensions = section.family === 'CHS' ? [section.od_mm, section.od_mm, section.t_mm, section.t_mm] :
        section.family === 'I' ? [section.d_mm, section.bf_mm, section.tf_mm, section.tw_mm] : [section.d_mm, section.b_mm, section.t_mm, section.t_mm];
      if (dimensions.some((v, i) => !close(v, parsed.dimensions[i], 0.001))) issues.push(`NC1 section dimensions differ: ${parsed.mark}`);
    }
  }
  for (const key of types.keys()) if (!seen.has(key)) issues.push(`missing NC1 type: ${key}`);
  return { issues, files: files.length, types: types.size, listed_exceptions: exceptions.length };
});
