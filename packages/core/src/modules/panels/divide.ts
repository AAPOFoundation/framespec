import type { Fit, Piece, UV } from './types.ts';
import { panelCap, panelCountMessage } from '../../budget.ts';

// A resource guard, not a fabrication limit. Reject impractically dense requests before allocating a grid.
// The cap on panels is the call budget (src/budget.ts): the panels a call may return and still be scored in time.
const maxPieces = 50_000;
let guard: { cls: 'patch' | 'ruled'; cap: number } | undefined;
/**
 * Run `body` with the panel cap of one surface class in force; panelling is synchronous, so the cap cannot leak.
 * A count over the cap lets panelling finish, up to twice the cap, so the refusal states the real panel count and the
 * time it implies; beyond twice the cap it stops at once and says "at least".
 */
export function withPanelCap(cls: 'patch' | 'ruled', body: () => Piece[]): Piece[] {
  guard = { cls, cap: panelCap(cls) };
  try {
    const pieces = body();
    if (pieces.length > guard.cap) throw new Error(panelCountMessage(cls, pieces.length));
    return pieces;
  } finally { guard = undefined; }
}
export function checkCount(count: number): number {
  if (!Number.isSafeInteger(count) || count < 1 || count > maxPieces) {
    throw new Error(`panels.max_width_m: panel count ${count} exceeds limit ${maxPieces}; increase max_width_m or max_length_m, or reduce the surface`);
  }
  if (guard && count > 2 * guard.cap) throw new Error(panelCountMessage(guard.cls, count, true));
  return count;
}
export function divisions(count: number): number[] {
  checkCount(count);
  return Array.from({ length: count + 1 }, (_, i) => i / count);
}
export function mergeCuts(...sets: number[][]): number[] {
  const ordered = sets.flat().sort((a, b) => a - b);
  return ordered.filter((value, i) => i === 0 || value - ordered[i - 1]! > 1e-12);
}
export function intervals(cuts: number[]): [number, number][] {
  return cuts.slice(1).map((end, i) => [cuts[i]!, end]);
}

const mm = (m: number) => Number((m * 1000).toFixed(1));
/**
 * A candidate panel whose cut size is nothing once the joint is taken off (the joint comes off each dimension once). `narrow_m` is the
 * narrowest side of the worst such panel before the joint. A patch cell that was being split to meet the surface tolerance reports the
 * split instead (patch.ts), since the sliver is then the effect and not the cause.
 */
export class JointConsumed extends Error {
  narrow_m: number;
  constructor(narrow_m: number, fit: Fit) {
    super(`panels.joint_m: joint consumes a panel: its narrowest side is ${mm(narrow_m)} mm against the ${mm(fit.joint_m)} mm joint; ` +
      (fit.joint_given ? `use a joint_m under ${mm(narrow_m)} mm or larger bays` : 'use larger bays (frame_set spacing) or set joint_m below that side'));
    this.narrow_m = narrow_m;
  }
}
/** Keep equal divisions within each original cell, measuring every candidate rather than just its centre. */
export function fitCell(uv: UV, fit: Fit, make: (uv: UV) => Piece, widthAlongU: boolean | (() => boolean) = true,
  cuts?: (uv: UV, nu: number, nv: number) => [number[], number[]]): Piece[] {
  let nu = 1, nv = 1;
  for (;;) {
    checkCount(nu * nv);
    if (fit.remaining !== undefined) {
      fit.remaining -= nu * nv;
      if (fit.remaining < 0) throw new Error('panels.max_width_m: work budget 100000 candidate panels exceeded; increase panel bounds or reduce the surface');
    }
    let widthRatio = 1, lengthRatio = 1;
    const pieces: Piece[] = [];
    const stations = cuts?.(uv, nu, nv);
    const u = (i: number) => stations ? stations[0][i]! : i === nu ? uv[2] : uv[0] + (uv[2] - uv[0]) * i / nu;
    const v = (j: number) => stations ? stations[1][j]! : j === nv ? uv[3] : uv[1] + (uv[3] - uv[1]) * j / nv;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const piece = make([u(i), v(j), u(i + 1), v(j + 1)]);
      widthRatio = Math.max(widthRatio, piece.developed.width_m / fit.width_m);
      lengthRatio = Math.max(lengthRatio, piece.developed.length_m / fit.length_m);
      pieces.push(piece);
    }
    if (widthRatio <= 1 + 1e-9 && lengthRatio <= 1 + 1e-9) {
      const consumed = pieces.filter(p => !(p.developed.width_m > 0 && p.developed.length_m > 0 && p.area_m2 > 0));
      if (consumed.length) throw new JointConsumed(Math.min(...consumed.map(p => Math.min(p.developed.width_m, p.developed.length_m) + fit.joint_m)), fit);
      return pieces;
    }
    const across = widthRatio <= 1 + 1e-9 ? 1 : Math.ceil(widthRatio - 1e-9);
    const along = lengthRatio <= 1 + 1e-9 ? 1 : Math.ceil(lengthRatio - 1e-9);
    const acrossU = typeof widthAlongU === 'function' ? widthAlongU() : widthAlongU;
    nu *= acrossU ? across : along;
    nv *= acrossU ? along : across;
  }
}
