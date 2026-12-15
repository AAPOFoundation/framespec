import type { DesignDoc, Point3 } from '../../model.ts';
import { ISF_CELL, isfAnalysis } from './isf.ts';
import { robotAnalysis, robotSection } from './robot-frame.ts';

const MAX_ITEMS = 2000;
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const r2 = (n: number) => Math.round(n * 100) / 100;
const pt = (p: Point3): Point3 => [r4(p[0]), r4(p[1]), r4(p[2])];
const ptMm = (p: Point3): Point3 => [r4(p[0] / 1000), r4(p[1] / 1000), r4(p[2] / 1000)];

export type PreviewFab = {
  cell_m: [number, number, number];
  clamp_m: number;
  member_roles: number[];
  member_r_m: number[];
  isf?: {
    ok: boolean; passed: number; failed: number; unique: number;
    max_angle_deg: number; min_t_mm: number; max_depth_m: number;
    worst: string | null; fix: string | null; panel_ok: number[];
  };
  robot?: {
    ok: boolean; members_ok: number; members_fail: number;
    waam_count: number; cope_count: number; refused_count: number;
    min_angle_deg: number;
    nodes: { at: Point3; r: number; ok: number; tips: Point3[] }[];
    welds: { at: Point3; dir: Point3; ok: number; waam: number }[];
  };
};

/** Compact deterministic DFM & robotic fabrication summary for interactive preview playback. */
export function fabData(doc: DesignDoc): PreviewFab | undefined {
  const mCount = doc.frame.members.length, pCount = doc.panels.items.length;
  if ((!mCount && !pCount) || mCount > MAX_ITEMS || pCount > MAX_ITEMS) return undefined;
  const out: PreviewFab = {
    cell_m: [...ISF_CELL.cell_envelope_m] as [number, number, number],
    clamp_m: ISF_CELL.clamping_border_m,
    member_roles: doc.frame.members.map(m => m.role === 'rib' ? 0 : m.role === 'purlin' ? 1 : 2),
    member_r_m: doc.frame.members.map(m => r4(Math.max(0.025, Math.min(0.09, Math.max(robotSection(m).depth_mm, robotSection(m).width_mm) / 2000)))),
  };
  const usesIsf = doc.profile === 'robotic-forming' || doc.panels.items.some(p => p.kind === 'double');
  if (pCount > 0 && usesIsf) try {
    const res = isfAnalysis(doc), s = res.summary;
    const okById = new Map(res.panels.map(p => [p.id, p.pass ? 1 : 0]));
    out.isf = {
      ok: s.pass, passed: s.passed, failed: s.failed, unique: s.unique_types,
      max_angle_deg: r2(s.worst_wall_angle_deg), min_t_mm: r2(s.min_thickness_mm),
      max_depth_m: r4(s.max_depth_m), worst: s.worst_panel,
      fix: s.fix ? s.fix.slice(0, 160) : null,
      panel_ok: doc.panels.items.map(p => okById.get(p.id) ?? 1),
    };
  } catch { /* skip ISF overlay on synthetic degenerate geometry */ }
  if (mCount > 0 && doc.connections.length > 0) try {
    const res = robotAnalysis(doc), s = res.summary;
    out.robot = {
      ok: s.pass, members_ok: s.members_passed, members_fail: s.members_failed,
      waam_count: s.waam_nodes, cope_count: s.laser_cope_joints, refused_count: s.refused_joints,
      min_angle_deg: r2(s.worst_angle_deg),
      nodes: res.waam_nodes.map(n => ({
        at: ptMm(n.at_mm), r: r4(n.hub_radius_mm / 1000), ok: n.pass ? 1 : 0,
        tips: n.stub_tips_mm.map(ptMm),
      })),
      welds: res.connections.map(c => ({
        at: ptMm(c.at_mm), dir: pt(c.torch_approach), ok: c.pass ? 1 : 0,
        waam: c.strategy === 'waam-node' ? 1 : 0,
      })),
    };
  } catch { /* skip robot overlay on synthetic degenerate geometry */ }
  return out;
}

export const playbackStyle = `.playbar{border-top:1px solid var(--edge);border-bottom:1px solid var(--edge);background:var(--card);gap:8px;padding:10px 22px}
#play{background:#205a68;color:#fff;border-color:#205a68;font-weight:600;padding:8px 14px}
#timeline{flex:1 1 180px;min-width:140px;max-width:340px;height:20px}
.phase{padding:6px 10px;min-height:36px;font-size:13px}.stage-note{font-size:13px;font-weight:600;color:#205a68}
@media(prefers-color-scheme:dark){#play{background:#348499;border-color:#348499}.stage-note{color:#7cc7d8}}
`;

export const playbackToggles = '<label><input id="edges" type="checkbox">Edges</label>' +
  '<label><input id="robot" type="checkbox">Robot cell</label>' +
  '<label><input id="dark-bg" type="checkbox">Dark canvas</label>';

export const playbackBar = `<nav aria-label="Build playback" class="playbar">` +
  `<button id="play" type="button">Play build</button>` +
  `<input id="timeline" type="range" min="0" max="1000" value="1000" aria-label="Build progress">` +
  `<button id="ph-frame" class="phase" type="button">1 Frame</button>` +
  `<button id="ph-robot" class="phase" type="button">2 Robot</button>` +
  `<button id="ph-form" class="phase" type="button">3 Forming</button>` +
  `<button id="ph-dfm" class="phase" type="button">4 DFM</button>` +
  `<button id="ph-full" class="phase" type="button">Full</button>` +
  `<label>Speed <select id="speed"><option value="0.5">0.5x</option><option value="1" selected>1x</option><option value="2">2x</option></select></label>` +
  `<label><input id="orbit" type="checkbox">Orbit</label>` +
  `<span id="stage" class="stage-note"></span></nav>`;
