// The document can be read at all: version, units, a parsable surface, members and panels with usable points and unique ids.
import { memberGeom, panelGeom } from '../../lib/geom.mjs';
import { readSurface } from '../../lib/surface.mjs';
import { briefFault, recordFault } from '../../lib/brief.mjs';
const ok = f => { try { return f() !== false; } catch { return false; } };
const share = (list, f) => list.length ? list.filter(x => ok(() => f(x))).length / list.length : 0;
// A cage surface (fs-judge19) is read from its recorded cage: finite points, quadrilateral faces with string ids and indices in
// range. Whether that cage is the one its inputs make is cage-honest's question, not this row's.
const cageReadable = c => Array.isArray(c?.vertices) && c.vertices.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)) && Array.isArray(c.faces) && c.faces.length > 0
  && c.faces.every(f => typeof f?.id === 'string' && Array.isArray(f.v) && f.v.length === 4 && f.v.every(i => Number.isInteger(i) && i >= 0 && i < c.vertices.length));
const unique = list => new Set(list.map(x => x?.id)).size === list.length && list.every(x => typeof x?.id === 'string');
export default { id: 'doc-wellformed', run(d) {
  const members = d.frame?.members ?? [], panels = d.panels?.items ?? [];
  const parts = {
    version: Number(d.framespec === 1), units: Number(d.units?.length === 'm' && d.units?.section === 'mm'),
    surface: Number(ok(() => (d.surface.kind === 'cage' ? cageReadable(d.surface.cage) : ['extrude', 'revolve', 'patch'].includes(d.surface.kind) && readSurface(d.surface) !== false))),
    members: share(members, m => typeof m.section === 'string' && typeof m.role === 'string' && memberGeom(m).length > 0),
    'member ids': Number(members.length > 0 && unique(members)),
    panels: share(panels, p => panelGeom(p).area > 0), 'panel ids': Number(panels.length > 0 && unique(panels)),
    supports: Number((d.frame?.supports ?? []).length > 0 && d.frame.supports.every(s => Array.isArray(s.at) && s.at.length === 3)),
  };
  // fs-judge38: the brief keys (brief-contract.md sections 2.1 and 4). Present only when the document has a brief or a record, so
  // a document without either keeps exactly the parts, score and evidence it had. A record without a brief is a fault.
  if (d.brief !== undefined || d.brief_measured !== undefined) parts.brief = Number(d.brief !== undefined && briefFault(d.brief) === null && (d.brief_measured === undefined || recordFault(d.brief_measured) === null));
  const values = Object.values(parts), failed = Object.keys(parts).filter(k => parts[k] < 1);
  return { score: values.reduce((a, b) => a + b, 0) / values.length, evidence: { members: members.length, panels: panels.length, failed },
    fix: failed.length ? `complete these parts of the design document: ${failed.join(', ')}` : '' };
} };
