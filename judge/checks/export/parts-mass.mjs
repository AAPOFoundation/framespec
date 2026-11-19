import { close, manifest, number, row, schedule } from './pack/read.mjs';
export default row('parts-mass', input => {
  const m = manifest(input), members = m.parts.filter(p => p.kind === 'member'), issues = [];
  const sum = (parts, key) => parts.reduce((s, p) => s + number(p[key]), 0);
  const manifest_kg = sum(members, 'mass_kg'), schedule_kg = sum(schedule(input, 'members.csv'), 'mass_kg');
  const document_kg = sum(input.doc.frame.members, 'mass_kg');
  if (!close(manifest_kg, schedule_kg, 0.01)) issues.push('member mass sum differs from members.csv by more than 0.01 kg');
  if (!close(manifest_kg, document_kg, 0.01)) issues.push('member mass sum differs from design.json by more than 0.01 kg');
  if (!close(manifest_kg, m.total_masses.members_kg, 0.01)) issues.push('manifest member total differs from its parts');
  // Sheet mass is deliberately separate: members.csv carries steel members only.
  const panels = m.parts.filter(p => p.kind === 'panel');
  if (panels.every(p => p.mass_kg !== null)) {
    const panel_kg = sum(panels, 'mass_kg');
    if (!close(panel_kg, m.total_masses.panels_kg, 0.01) || !close(panel_kg + manifest_kg, m.total_masses.total_kg, 0.01))
      issues.push('manifest sheet/whole-pack mass totals differ from its parts');
  }
  return { issues, manifest_kg, schedule_kg, document_kg };
});
