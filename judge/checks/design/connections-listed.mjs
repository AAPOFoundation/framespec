// The connection list matches the frame. Two shares, and the score is the lower:
//   sound    connections that name two or more existing members and a point that lies on each of them
//   listed   places where two members touch (lib/frame.mjs memberContacts) at which both are named by connections at that point
// One connection may name every member that meets at a node. The type of a connection is not judged (connections-resolved).
import { label } from '../../lib/api.mjs';
import { dist, memberGeom, pointLineDist } from '../../lib/geom.mjs';
import {boundsOf,boxIndex} from '../../lib/spatial.mjs';
import { memberContacts } from '../../lib/frame.mjs';
export default { id: 'connections-listed', run(d, ctx) {
  const tol = ctx.thresholds.frame.node_tol_m, lines = new Map(); for (const m of d.frame?.members ?? []) { try { lines.set(m.id, memberGeom(m, 48).line); } catch { /* doc-wellformed */ } }
  if (!lines.size) return null;
  const list = Array.isArray(d.connections) ? d.connections : [], point = c => Array.isArray(c?.at) && c.at.length === 3 && c.at.every(Number.isFinite);
  const sound = list.filter(c => point(c) && Array.isArray(c.members) && c.members.length >= 2 && c.members.every(id => lines.has(id) && pointLineDist(c.at, lines.get(id)) <= tol));
  const query=boxIndex(sound.map(c=>boundsOf([c.at],3*tol)));
  const contacts = memberContacts(d, tol), named = (id, at) => query(boundsOf([at])).some(k => sound[k].members.includes(id) && dist(sound[k].at, at) <= 3 * tol), unlisted = contacts.filter(k => !(named(k.a, k.at) && named(k.b, k.at)));
  const a = list.length ? sound.length / list.length : contacts.length ? 0 : 1, b = contacts.length ? 1 - unlisted.length / contacts.length : 1;
  return { score: Math.min(a, b), evidence: { connections: list.length, unsound: list.length - sound.length, contacts: contacts.length, unlisted: unlisted.length, first: unlisted[0] ? [label(unlisted[0].a, 80), label(unlisted[0].b, 80)] : null },
    fix: list.length - sound.length ? `${list.length - sound.length} connections name a missing member or a point off a member; list each connection with its members and the point where they meet`
      : unlisted.length ? `${label(unlisted[0].a)} and ${label(unlisted[0].b)} touch with no connection listed there, and ${unlisted.length - 1} more; list every place where members meet` : '' };
} };
