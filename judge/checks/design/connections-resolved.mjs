// Share of member connections that name a connection type. The MVP leaves every connection "unresolved", so
// thresholds.json gives this check weight 0: it is reported and does not move the total.
export default { id: 'connections-resolved', run(d) {
  const list = d.connections ?? []; if (!list.length) return { score: 0, evidence: { connections: 0 }, fix: 'list each member-to-member connection with its position' };
  const open = list.filter(c => !c.type || c.type === 'unresolved').length;
  return { score: 1 - open / list.length, evidence: { connections: list.length, unresolved: open }, fix: open ? `${open} connections have no type; connection design is outside the MVP` : '' };
} };
