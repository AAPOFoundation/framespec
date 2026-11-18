// The connection list matches the frame. Two shares, and the score is the lower:
//   sound    connections that name two or more existing members and a point that lies on each of them
//   listed   places where two members touch (lib/frame.mjs memberContacts) at which both are named by connections at that point
// One connection may name every member that meets at a node. The type of a connection is not judged (connections-resolved).
// fs-judge30 (review s18 finding 1): a third share, the frame record. The document's recorded frame (frame.rules and spec.frame
// spacings, frame.counts, frame.rules' rib_section and purlin_section where recorded) agrees with the frame measured from the members
// (lib/spacing.mjs frameRecord), or the share is 0. Review s18 deleted rib-4 end to end from the Free recipe, leaving every panel
// corner on a crossing member, and the document was accepted at 0.918 while its rules, counts and spec described seven ribs at
// 1.116 m and the members held six with a 2.23 m bay; reference-free without purlin-4 or rib-4 was accepted at 0.9145. The
// deletion now reads 2.23 m against 1.116 m (and six ribs against seven), and this row, critical, holds the total at 0.6 of
// the mean. Rewriting the rules to the measured bay leaves spec.frame's upper bound and the counts disagreeing; a document that
// rewrites all three describes its frame truly, and the preliminary rows then read its real bay (lib/prelim.mjs floors a
// purlin at the measured bay; the record may only add to it). Tolerance: thresholds.json frame.spacing_record_ratio and its note.
import { label } from '../../lib/api.mjs';
import { dist, memberGeom, pointLineDist } from '../../lib/geom.mjs';
import {boundsOf,boxIndex} from '../../lib/spatial.mjs';
import { memberContacts } from '../../lib/frame.mjs';
import { frameRecord } from '../../lib/spacing.mjs';
export default { id: 'connections-listed', run(d, ctx) {
  const tol = ctx.thresholds.frame.node_tol_m, lines = new Map(); for (const m of d.frame?.members ?? []) { try { lines.set(m.id, memberGeom(m, 48).line); } catch { /* doc-wellformed */ } }
  if (!lines.size) return null;
  const list = Array.isArray(d.connections) ? d.connections : [], point = c => Array.isArray(c?.at) && c.at.length === 3 && c.at.every(Number.isFinite);
  const sound = list.filter(c => point(c) && Array.isArray(c.members) && c.members.length >= 2 && c.members.every(id => lines.has(id) && pointLineDist(c.at, lines.get(id)) <= tol));
  const query=boxIndex(sound.map(c=>boundsOf([c.at],3*tol)));
  const contacts = memberContacts(d, tol), named = (id, at) => query(boundsOf([at])).some(k => sound[k].members.includes(id) && dist(sound[k].at, at) <= 3 * tol), unlisted = contacts.filter(k => !(named(k.a, k.at) && named(k.b, k.at)));
  const a = list.length ? sound.length / list.length : contacts.length ? 0 : 1, b = contacts.length ? 1 - unlisted.length / contacts.length : 1;
  const record = frameRecord(d, { tol, ratio: ctx.thresholds.frame.spacing_record_ratio }), wrong = record.disagree, w = wrong[0];
  return { score: wrong.length ? 0 : Math.min(a, b), evidence: { connections: list.length, unsound: list.length - sound.length, contacts: contacts.length, unlisted: unlisted.length, first: unlisted[0] ? [label(unlisted[0].a, 80), label(unlisted[0].b, 80)] : null,
      record_wrong: wrong.length, ...(w ? { record_first: label(w.what, 40), recorded: label(w.recorded, 40), measured: label(w.measured, 40) } : {}) },
    fix: w ? `${label(w.what, 32)} records ${label(w.recorded, 16)}, the members measure ${label(w.measured, 16)}${w.between ? ` (${label(w.between[0], 20)} to ${label(w.between[1], 20)})` : w.member ? ` (${label(w.member, 20)})` : ''}, ${wrong.length - 1} more; rerun frame_set or record the frame as built`
      : list.length - sound.length ? `${list.length - sound.length} connections name a missing member or a point off a member; list each connection with its members and the point where they meet`
      : unlisted.length ? `${label(unlisted[0].a)} and ${label(unlisted[0].b)} touch with no connection listed there, and ${unlisted.length - 1} more; list every place where members meet` : '' };
} };
