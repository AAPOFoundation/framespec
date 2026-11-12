// The document can be read at all: version, units, a parsable surface, members and panels with usable points and unique ids.
import { memberGeom, panelGeom } from '../../lib/geom.mjs';
import { readSurface } from '../../lib/surface.mjs';
const ok = f => { try { return f() !== false; } catch { return false; } };
const share = (list, f) => list.length ? list.filter(x => ok(() => f(x))).length / list.length : 0;
const unique = list => new Set(list.map(x => x?.id)).size === list.length && list.every(x => typeof x?.id === 'string');
export default { id: 'doc-wellformed', run(d) {
  const members = d.frame?.members ?? [], panels = d.panels?.items ?? [];
  const parts = {
    version: Number(d.framespec === 1), units: Number(d.units?.length === 'm' && d.units?.section === 'mm'),
    surface: Number(ok(() => ['extrude', 'revolve', 'patch'].includes(d.surface.kind) && readSurface(d.surface) !== false)),
    members: share(members, m => typeof m.section === 'string' && typeof m.role === 'string' && memberGeom(m).length > 0),
    'member ids': Number(members.length > 0 && unique(members)),
    panels: share(panels, p => panelGeom(p).area > 0), 'panel ids': Number(panels.length > 0 && unique(panels)),
    supports: Number((d.frame?.supports ?? []).length > 0 && d.frame.supports.every(s => Array.isArray(s.at) && s.at.length === 3)),
  };
  const values = Object.values(parts), failed = Object.keys(parts).filter(k => parts[k] < 1);
  return { score: values.reduce((a, b) => a + b, 0) / values.length, evidence: { members: members.length, panels: panels.length, failed },
    fix: failed.length ? `complete these parts of the design document: ${failed.join(', ')}` : '' };
} };
