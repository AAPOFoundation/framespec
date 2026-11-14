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
      for (const p of pieces) if (!(p.developed.width_m > 0 && p.developed.length_m > 0 && p.area_m2 > 0)) {
        throw new Error('panels.joint_m: joint consumes a panel; reduce joint_m or use larger bays');
      }
      return pieces;
    }
    const across = widthRatio <= 1 + 1e-9 ? 1 : Math.ceil(widthRatio - 1e-9);
    const along = lengthRatio <= 1 + 1e-9 ? 1 : Math.ceil(lengthRatio - 1e-9);
    const acrossU = typeof widthAlongU === 'function' ? widthAlongU() : widthAlongU;
    nu *= acrossU ? across : along;
    nv *= acrossU ? along : across;
  }
}

/**
 * Make a patch layout conforming: every border is shared whole by one neighbour or lies on the skin edge, so no panel ends part way along
 * another's border (a T-junction). A neighbour's end point inside a panel's border cuts that panel through, along the parameter line,
 * and the cut meets the next panels in turn until it reaches the skin edge or a line already cut there. Each new rectangle is made again by
 * `remake` (the cell's own panel rules over the smaller rectangle). Cut positions are always existing edge coordinates, so the
 * process ends; pieces keep their order, a split piece's parts taking its place in u-then-v order.
 */
export function conform(pieces: Piece[], remake: (uv: UV) => Piece): Piece[] {
  const EPS = 1e-9;
  type Entry = { uv: UV; piece: Piece };
  let entries: Entry[] = pieces.map(piece => ({ uv: (piece as { uv?: UV }).uv as UV, piece }));
  if (entries.some(e => !e.uv)) return pieces;
  const distinct = (xs: number[]) => xs.sort((a, b) => a - b).filter((x, i) => i === 0 || x - xs[i - 1]! > EPS);
  for (let round = 0; round < 64; round++) {
    const cuts = entries.map(() => ({ u: [] as number[], v: [] as number[] }));
    entries.forEach((r, k) => {
      const [u0, v0, u1, v1] = r.uv;
      entries.forEach((q, m) => {
        if (m === k) return;
        const [a0, b0, a1, b1] = q.uv;
        if (Math.abs(b0 - v1) <= EPS || Math.abs(b1 - v0) <= EPS) for (const x of [a0, a1]) if (x > u0 + EPS && x < u1 - EPS) cuts[k]!.u.push(x);
        if (Math.abs(a0 - u1) <= EPS || Math.abs(a1 - u0) <= EPS) for (const y of [b0, b1]) if (y > v0 + EPS && y < v1 - EPS) cuts[k]!.v.push(y);
      });
    });
    if (cuts.every(c => !c.u.length && !c.v.length)) return entries.map(e => e.piece);
    const next: Entry[] = [];
    entries.forEach((e, k) => {
      const [u0, v0, u1, v1] = e.uv, us = distinct([u0, ...cuts[k]!.u, u1]), vs = distinct([v0, ...cuts[k]!.v, v1]);
      if (us.length === 2 && vs.length === 2) { next.push(e); return; }
      for (let i = 0; i + 1 < us.length; i++) for (let j = 0; j + 1 < vs.length; j++) {
        const uv: UV = [us[i]!, vs[j]!, us[i + 1]!, vs[j + 1]!];
        next.push({ uv, piece: remake(uv) });
      }
    });
    checkCount(next.length);
    entries = next;
  }
  throw new Error('panels.surface: the panel layout does not close into whole shared borders; use a ruled surface or larger panel bounds');
}
