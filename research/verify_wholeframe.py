#!/usr/bin/env python3
"""Independent 3D Euler-Bernoulli FE cross-checker for Framespec design.json.

Builds a standalone NumPy/SciPy sparse 3D frame model (N, mm units) from any
Framespec exported design.json, supporting both bolted-crossing and rigid-joint
modes. Verifies global vertical force and 3D moment equilibrium, and compares
maximum stretch deflection ratios and bending stress ratios against
judge/lib/wholeframe.mjs and judge/pilot/wholeframe-fixtures/expected.json.

Usage:
  python research/verify_wholeframe.py <design.json> [--data data] [--profile robotic-forming] [--mode bolted|rigid|both] [--step 0.4] [--json]
  python research/verify_wholeframe.py --fixtures [--mode bolted|rigid|both] [--step 0.4] [--json]
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
from scipy.sparse import csc_matrix
from scipy.sparse.linalg import spsolve

REPO_ROOT = Path(__file__).resolve().parent.parent


def _rounded_rect(b: float, d: float, r: float) -> tuple[float, float]:
    q = math.pi / 4.0
    k = math.pi / 16.0 - 4.0 / (9.0 * math.pi)
    area = b * d - (4.0 - math.pi) * r * r
    sq = (r**4) / 12.0 + r * r * (d / 2.0 - r / 2.0) ** 2
    qd = k * (r**4) + q * r * r * (d / 2.0 - r + 4.0 * r / (3.0 * math.pi)) ** 2
    ix = b * (d**3) / 12.0 - 4.0 * (sq - qd)
    return area, ix


def section_props(sec: dict[str, Any], density: float = 7850.0) -> dict[str, float]:
    fam = sec["family"]
    if fam == "CHS":
        D = float(sec["od_mm"])
        d = D - 2.0 * float(sec["t_mm"])
        area = math.pi / 4.0 * (D * D - d * d)
        ix = iy = math.pi / 64.0 * (D**4 - d**4)
        depth = D
        width = D
        J = 2.0 * ix
    elif fam in ("SHS", "RHS"):
        b = float(sec["b_mm"])
        d = float(sec["d_mm"])
        t = float(sec["t_mm"])
        ro = float(sec.get("r_out_mm", 0.0))
        ri = max(0.0, ro - t)
        ox_a, ox_ix = _rounded_rect(b, d, ro)
        in_a, in_ix = _rounded_rect(b - 2.0 * t, d - 2.0 * t, ri)
        _, oy_ix = _rounded_rect(d, b, ro)
        _, in_iy = _rounded_rect(d - 2.0 * t, b - 2.0 * t, ri)
        area = ox_a - in_a
        ix = ox_ix - in_ix
        iy = oy_ix - in_iy
        depth = d
        width = b
        bm = b - t
        hm = d - t
        J = 2.0 * t * bm * bm * hm * hm / (bm + hm)
    elif fam == "I":
        d = float(sec["d_mm"])
        b = float(sec["bf_mm"])
        tf = float(sec["tf_mm"])
        tw = float(sec["tw_mm"])
        area = 2.0 * b * tf + (d - 2.0 * tf) * tw
        ix = (b * d**3 - (b - tw) * (d - 2.0 * tf) ** 3) / 12.0
        iy = (2.0 * tf * b**3 + (d - 2.0 * tf) * tw**3) / 12.0
        depth = d
        width = b
        J = (2.0 * b * tf**3 + (d - 2.0 * tf) * tw**3) / 3.0
    else:
        raise ValueError(f"Unsupported section family: {fam}")
    return {
        "area_mm2": area,
        "ix_mm4": ix,
        "iy_mm4": iy,
        "zx_mm3": ix / (depth / 2.0),
        "zy_mm3": iy / (width / 2.0),
        "j_mm4": J,
        "depth_mm": depth,
        "mass_kg_m": area * 1e-6 * density,
    }


def _pick(obj: dict[str, Any] | None, path: str) -> Any:
    cur: Any = obj
    for part in path.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur


class Context:
    def __init__(self, data_dir: Path, profile_name: str, repo_root: Path = REPO_ROOT):
        self.data_dir = data_dir
        self.thresholds = json.loads((repo_root / "judge" / "thresholds.json").read_text("utf-8"))
        self.limits = json.loads((data_dir / "limits.json").read_text("utf-8"))
        prof_path = data_dir / "profiles" / f"{profile_name}.json"
        self.profile = json.loads(prof_path.read_text("utf-8")) if prof_path.exists() else {}
        self.density = self.lim("steel.density_kg_m3")
        self.catalog: dict[str, dict[str, Any]] = {}
        for p in sorted((data_dir / "catalog").glob("*.json")):
            raw = json.loads(p.read_text("utf-8"))
            fam = raw["family"]
            fy = float(raw["fy_mpa"])
            for s in raw.get("sections", []):
                rec = {**s, "family": fam, "fy_mpa": fy}
                rec["props"] = section_props(rec, self.density)
                self.catalog[s["name"]] = rec
        self.cladding: dict[str, dict[str, Any]] = {}
        for p in sorted((data_dir / "cladding").glob("*.json")):
            raw = json.loads(p.read_text("utf-8"))
            for s in raw.get("sheets", []):
                self.cladding[s["name"]] = s

    def lim(self, path: str) -> float:
        node = _pick(self.profile.get("limits"), path)
        if node is None:
            node = _pick(self.limits, path)
        if not isinstance(node, dict) or "value" not in node:
            raise KeyError(f"Missing limit: {path}")
        return float(node["value"])

    def section(self, member: dict[str, Any]) -> dict[str, Any]:
        name = member.get("section")
        if name in self.catalog:
            return self.catalog[name]
        custom = member.get("custom")
        if isinstance(custom, dict) and custom.get("family"):
            rec = {"name": name, **custom, "fy_mpa": float(custom["fy_mpa"])}
            rec["props"] = section_props(rec, self.density)
            return rec
        raise KeyError(f"Unknown section: {name}")


def _unit(v: np.ndarray) -> np.ndarray:
    n = float(np.linalg.norm(v))
    return v / n if n > 0.0 else np.zeros(3)


def _basis(x: np.ndarray) -> np.ndarray:
    x = _unit(x)
    ref = np.array([1.0, 0.0, 0.0]) if abs(x[2]) > 0.95 else np.array([0.0, 0.0, 1.0])
    y = _unit(np.cross(ref, x))
    z = np.cross(x, y)
    return np.vstack([x, y, z])


def _arc3(start: np.ndarray, through: np.ndarray, end: np.ndarray) -> dict[str, Any]:
    a = start - end
    b = through - end
    axb = np.cross(a, b)
    d = float(np.dot(axb, axb))
    if d < 1e-18:
        return {"centre": None, "length": float(np.linalg.norm(a))}
    centre = end + np.cross(b * float(np.dot(a, a)) - a * float(np.dot(b, b)), axb) / (2.0 * d)
    radius = float(np.linalg.norm(start - centre))
    u = (start - centre) / radius
    n = np.cross(through - start, end - start)
    v = np.cross(n / float(np.linalg.norm(n)), u)
    q = end - centre
    ang = math.atan2(float(np.dot(q, v)), float(np.dot(q, u)))
    if ang < 0.0:
        ang += 2.0 * math.pi
    return {"centre": centre, "radius": radius, "angle": ang, "u": u, "v": v, "length": radius * ang}


def member_polyline(m: dict[str, Any], samples: int = 48) -> np.ndarray:
    shape = m.get("shape")
    if shape == "spline":
        return np.asarray(m["path"], dtype=float)
    start = np.asarray(m["start"], dtype=float)
    end = np.asarray(m["end"], dtype=float)
    if shape != "arc":
        return np.vstack([start, end])
    arc = _arc3(start, np.asarray(m["mid"], dtype=float), end)
    if arc["centre"] is None:
        return np.vstack([start, end])
    ts = np.linspace(0.0, arc["angle"], samples + 1)
    return (
        arc["centre"][None, :]
        + np.cos(ts)[:, None] * (arc["radius"] * arc["u"])[None, :]
        + np.sin(ts)[:, None] * (arc["radius"] * arc["v"])[None, :]
    )


def _cum_lengths(pts: np.ndarray) -> np.ndarray:
    diffs = np.linalg.norm(pts[1:] - pts[:-1], axis=1)
    return np.concatenate([[0.0], np.cumsum(diffs)])


def _point_at(pts: np.ndarray, cum: np.ndarray, s: float) -> tuple[np.ndarray, int, np.ndarray]:
    k = int(np.searchsorted(cum, s, side="left"))
    k = max(1, min(len(cum) - 1, k))
    ds = cum[k] - cum[k - 1]
    t = 0.0 if ds <= 0.0 else (s - cum[k - 1]) / ds
    p = pts[k - 1] + (pts[k] - pts[k - 1]) * t
    d = _unit(pts[k] - pts[k - 1])
    return p, k, d


def _project(pts: np.ndarray, cum: np.ndarray, p: np.ndarray) -> tuple[float, float, int]:
    a = pts[:-1]
    ab = pts[1:] - a
    l2 = np.einsum("ij,ij->i", ab, ab)
    ap = p[None, :] - a
    dot_ap_ab = np.einsum("ij,ij->i", ap, ab)
    t = np.where(l2 > 0.0, np.clip(dot_ap_ab / np.where(l2 > 0.0, l2, 1.0), 0.0, 1.0), 0.0)
    proj = a + ab * t[:, None]
    d2 = np.einsum("ij,ij->i", p[None, :] - proj, p[None, :] - proj)
    idx = int(np.argmin(d2))
    s = float(cum[idx] + (cum[idx + 1] - cum[idx]) * t[idx])
    return float(math.sqrt(d2[idx])), s, idx + 1


def _seg_seg(p1: np.ndarray, q1: np.ndarray, p2: np.ndarray, q2: np.ndarray) -> tuple[float, float, float]:
    u = q1 - p1
    v = q2 - p2
    w = p1 - p2
    a = float(np.dot(u, u))
    b = float(np.dot(u, v))
    c = float(np.dot(v, v))
    d = float(np.dot(u, w))
    e = float(np.dot(v, w))
    D = a * c - b * b
    if D < 1e-18:
        sN, sD = 0.0, 1.0
        tN, tD = e, c
    else:
        sN = b * e - c * d
        tN = a * e - b * d
        sD = tD = D
        if sN < 0.0:
            sN = 0.0
            tN = e
            tD = c
        elif sN > sD:
            sN = sD
            tN = e + b
            tD = c
    if tN < 0.0:
        tN = 0.0
        if -d < 0.0:
            sN = 0.0
        elif -d > a:
            sN = sD
        else:
            sN = -d
            sD = a
    elif tN > tD:
        tN = tD
        if (-d + b) < 0.0:
            sN = 0.0
        elif (-d + b) > a:
            sN = sD
        else:
            sN = -d + b
            sD = a
    sc = 0.0 if abs(sN) < 1e-18 else (sN / sD if sD != 0.0 else 0.0)
    tc = 0.0 if abs(tN) < 1e-18 else (tN / tD if tD != 0.0 else 0.0)
    sc = max(0.0, min(1.0, sc))
    tc = max(0.0, min(1.0, tc))
    diff = (p1 + sc * u) - (p2 + tc * v)
    return float(np.linalg.norm(diff)), sc, tc


def _box_of(pts: np.ndarray, pad: float) -> tuple[np.ndarray, np.ndarray]:
    return pts.min(axis=0) - pad, pts.max(axis=0) + pad


def _apart(b1: tuple[np.ndarray, np.ndarray], b2: tuple[np.ndarray, np.ndarray]) -> bool:
    return bool(np.any(b1[1] < b2[0]) or np.any(b2[1] < b1[0]))


def build_frame_model(doc: dict[str, Any], tol: float, kink_deg: float) -> dict[str, Any]:
    pieces: list[dict[str, Any]] = []
    for m in doc.get("frame", {}).get("members", []):
        pts = member_polyline(m, 24)
        if len(pts) < 2:
            continue
        cum = _cum_lengths(pts)
        if not (cum[-1] > 0.0):
            continue
        out0 = _unit(pts[0] - pts[1])
        out1 = _unit(pts[-1] - pts[-2])
        pieces.append({"m": m, "line": pts, "length": float(cum[-1]), "out": [out0, out1]})

    cos_kink = math.cos(math.radians(kink_deg))
    ends = []
    for i, p in enumerate(pieces):
        ends.append((i, 0, p["line"][0]))
        ends.append((i, 1, p["line"][-1]))

    pairs = []
    for a in range(len(ends)):
        ia, ea, pa = ends[a]
        for b in range(a + 1, len(ends)):
            ib, eb, pb = ends[b]
            if ia == ib or abs(pa[0] - pb[0]) > tol or float(np.linalg.norm(pa - pb)) > tol:
                continue
            straight = -float(np.dot(pieces[ia]["out"][ea], pieces[ib]["out"][eb]))
            if straight >= cos_kink:
                pairs.append((straight, a, b))
    pairs.sort(key=lambda x: (-x[0], x[1], x[2]))
    link = [-1] * len(ends)
    for _, a, b in pairs:
        if link[a] < 0 and link[b] < 0:
            link[a] = b
            link[b] = a

    used = [False] * len(pieces)
    lines: list[dict[str, Any]] = []

    def walk(start_i: int, entry_e: int) -> None:
        pts_list: list[np.ndarray] = []
        seg: list[int] = []
        ids: list[str] = []
        closed = False
        cur, entry = start_i, entry_e
        while True:
            used[cur] = True
            ids.append(pieces[cur]["m"]["id"])
            arr = pieces[cur]["line"] if entry == 0 else pieces[cur]["line"][::-1]
            start_k = 1 if pts_list else 0
            for k in range(start_k, len(arr)):
                pts_list.append(arr[k])
                if len(pts_list) > 1:
                    seg.append(cur)
            nxt = link[2 * cur + (1 - entry)]
            if nxt < 0:
                break
            ni, ne, _ = ends[nxt]
            if ni == start_i:
                closed = True
                break
            if used[ni]:
                break
            cur, entry = ni, ne
        pts = np.asarray(pts_list, dtype=float)
        cum = _cum_lengths(pts)
        lines.append({
            "ids": ids,
            "pts": pts,
            "cum": cum,
            "seg": seg,
            "total": float(cum[-1]),
            "closed": closed,
            "box": _box_of(pts, tol),
            "supports": [],
            "contacts": [],
            "level": math.inf,
        })

    for i in range(len(pieces)):
        if not used[i] and (link[2 * i] < 0 or link[2 * i + 1] < 0):
            walk(i, 0 if link[2 * i] < 0 else 1)
    for i in range(len(pieces)):
        if not used[i]:
            walk(i, 0)

    # Contacts between distinct lines (vectorized segment AABB pre-filter)
    line_seg_boxes = []
    for L in lines:
        p0, p1 = L["pts"][:-1], L["pts"][1:]
        lo = np.minimum(p0, p1) - tol
        hi = np.maximum(p0, p1) + tol
        line_seg_boxes.append((lo, hi))
    for a in range(len(lines)):
        A = lines[a]
        alo, ahi = line_seg_boxes[a]
        for b in range(a + 1, len(lines)):
            B = lines[b]
            if _apart(A["box"], B["box"]):
                continue
            blo, bhi = line_seg_boxes[b]
            # Broadcast AABB overlap: (nA, 1, 3) vs (1, nB, 3)
            ov = np.all((ahi[:, None, :] >= blo[None, :, :]) & (bhi[None, :, :] >= alo[:, None, :]), axis=2)
            ii, jj = np.nonzero(ov)
            if len(ii) == 0:
                continue
            hits = []
            for i_idx, j_idx in zip(ii.tolist(), jj.tolist()):
                i, j = i_idx + 1, j_idx + 1
                d, sc, tc = _seg_seg(A["pts"][i - 1], A["pts"][i], B["pts"][j - 1], B["pts"][j])
                if d <= tol:
                    sa = float(A["cum"][i - 1] + (A["cum"][i] - A["cum"][i - 1]) * sc)
                    sbb = float(B["cum"][j - 1] + (B["cum"][j] - B["cum"][j - 1]) * tc)
                    hits.append((sa, sbb))
            hits.sort(key=lambda x: x[0])
            last = None
            for sa, sbb in hits:
                if last is not None and sa - last[0] <= 4.0 * tol and abs(sbb - last[1]) <= 4.0 * tol:
                    continue
                last = (sa, sbb)
                A["contacts"].append({"other": b, "s": sa, "so": sbb})
                B["contacts"].append({"other": a, "s": sbb, "so": sa})

    # Supports on lines
    for sup in doc.get("frame", {}).get("supports", []):
        at = sup.get("at")
        if not isinstance(at, list) or len(at) != 3:
            continue
        pt = np.asarray(at, dtype=float)
        for L in lines:
            if np.any(pt < L["box"][0]) or np.any(pt > L["box"][1]):
                continue
            d, s, _ = _project(L["pts"], L["cum"], pt)
            if d <= tol:
                L["supports"].append(s)

    # BFS levels from supported lines
    queue = [i for i, L in enumerate(lines) if L["supports"]]
    for i in queue:
        lines[i]["level"] = 0
    while queue:
        nxt_q = []
        for i in queue:
            for c in lines[i]["contacts"]:
                if math.isinf(lines[c["other"]]["level"]):
                    lines[c["other"]]["level"] = lines[i]["level"] + 1
                    nxt_q.append(c["other"])
        queue = nxt_q

    def at_end(L: dict[str, Any], s: float) -> bool:
        return (not L["closed"]) and (s <= tol or L["total"] - s <= tol)

    for L in lines:
        raw_held = list(L["supports"]) + [
            c["s"]
            for c in L["contacts"]
            if lines[c["other"]]["level"] < L["level"] or at_end(L, c["s"])
        ]
        raw_held.sort()
        held: list[float] = []
        for s in raw_held:
            if not held or s - held[-1] > tol:
                held.append(s)
        cuts = []
        if L["closed"]:
            if len(held) > 1 and L["total"] - held[-1] + held[0] <= tol:
                held.pop()
            if len(held) > 1:
                for k in range(len(held)):
                    nxt_s = held[k + 1] if k + 1 < len(held) else held[0] + L["total"]
                    cuts.append({"kind": "span", "from": held[k], "to": nxt_s})
            else:
                s0 = held[0] if held else 0.0
                cuts.append({"kind": "span", "from": s0, "to": s0 + L["total"]})
        elif not held:
            cuts.append({"kind": "span", "from": 0.0, "to": L["total"]})
        else:
            if held[0] > tol:
                cuts.append({"kind": "cantilever", "from": held[0], "to": 0.0})
            for k in range(1, len(held)):
                cuts.append({"kind": "span", "from": held[k - 1], "to": held[k]})
            if L["total"] - held[-1] > tol:
                cuts.append({"kind": "cantilever", "from": held[-1], "to": L["total"]})

        stretches = []
        for cut in cuts:
            lo = min(cut["from"], cut["to"])
            hi = max(cut["from"], cut["to"])
            wrap = (lambda s, tot=L["total"]: ((s % tot) + tot) % tot) if L["closed"] else (lambda s: s)
            pa, _, _ = _point_at(L["pts"], L["cum"], wrap(lo))
            pb, _, _ = _point_at(L["pts"], L["cum"], wrap(hi))
            chord = float(np.linalg.norm(pb - pa))
            s_pts = [pa]
            for k in range(1, 17):
                q, _, _ = _point_at(L["pts"], L["cum"], wrap(lo + (hi - lo) * k / 16.0))
                s_pts.append(q)
            for k in range(1, len(L["pts"])):
                s_v = float(L["cum"][k])
                for turn in ([0.0, L["total"]] if L["closed"] else [0.0]):
                    if lo < s_v + turn < hi:
                        s_pts.append(L["pts"][k])
            ab = pb - pa
            l2 = float(np.dot(ab, ab))
            rise = 0.0
            for pt in s_pts:
                t = max(0.0, min(1.0, float(np.dot(pt - pa, ab)) / l2)) if l2 > 0.0 else 0.0
                rise = max(rise, float(pt[2] - (pa[2] + ab[2] * t)))
            _, mid_k, mid_dir = _point_at(L["pts"], L["cum"], wrap((lo + hi) / 2.0))
            stretches.append({
                "kind": cut["kind"],
                "length": hi - lo,
                "chord": chord,
                "rise_ratio": (rise / chord) if chord > 0.0 else 0.0,
                "dir": mid_dir,
                "id": pieces[L["seg"][mid_k - 1]]["m"]["id"],
                "from": lo,
                "to": hi,
                "free": cut["to"] if cut["kind"] == "cantilever" else None,
            })
        L["held"] = held
        L["stretches"] = stretches

    return {"pieces": pieces, "lines": lines, "tol": tol}


def member_contacts(doc: dict[str, Any], tol: float) -> list[dict[str, Any]]:
    pieces = []
    for m in doc.get("frame", {}).get("members", []):
        pts = member_polyline(m, 24)
        if len(pts) >= 2 and _cum_lengths(pts)[-1] > 0.0:
            p0, p1 = pts[:-1], pts[1:]
            slo = np.minimum(p0, p1) - tol
            shi = np.maximum(p0, p1) + tol
            pieces.append((m["id"], pts, _box_of(pts, tol), slo, shi))
    out = []
    for a in range(len(pieces)):
        id_a, pa, ba, alo, ahi = pieces[a]
        for b in range(a + 1, len(pieces)):
            id_b, pb, bb, blo, bhi = pieces[b]
            if _apart(ba, bb):
                continue
            ov = np.all((ahi[:, None, :] >= blo[None, :, :]) & (bhi[None, :, :] >= alo[:, None, :]), axis=2)
            ii, jj = np.nonzero(ov)
            if len(ii) == 0:
                continue
            hits = []
            for i_idx, j_idx in zip(ii.tolist(), jj.tolist()):
                i, j = i_idx + 1, j_idx + 1
                d, sc, _ = _seg_seg(pa[i - 1], pa[i], pb[j - 1], pb[j])
                if d <= tol:
                    hits.append((i, j, pa[i - 1] + (pa[i] - pa[i - 1]) * sc))
            found: list[np.ndarray] = []
            for _, _, pt in hits:
                if not any(float(np.linalg.norm(pt - q)) <= 4.0 * tol for q in found):
                    found.append(pt)
            for pt in found:
                out.append({"a": id_a, "b": id_b, "at": pt})
    return out


def roof_load_kpa(doc: dict[str, Any], ctx: Context) -> float:
    loads = doc.get("loads") or {}
    live = max(float(loads.get("roof_live_kpa") or 0.0), ctx.lim("prelim.roof_live_kpa"))
    sheet_name = (doc.get("panels") or {}).get("sheet")
    sheet = ctx.cladding.get(sheet_name)
    sheet_dead = (
        ctx.lim("cladding.density_kg_m3") * 9.81 * float(sheet["thickness_mm"]) / 1e6
        if sheet is not None
        else 0.0
    )
    dead = max(float(loads.get("cladding_dead_kpa") or 0.0), sheet_dead)
    return live + dead


def panel_corners(panel: dict[str, Any]) -> list[np.ndarray] | None:
    if panel.get("kind") == "double" and isinstance(panel.get("grid"), list):
        g = panel["grid"]
        return [
            np.asarray(g[0][0], dtype=float),
            np.asarray(g[-1][0], dtype=float),
            np.asarray(g[-1][-1], dtype=float),
            np.asarray(g[0][-1], dtype=float),
        ]
    corners = panel.get("corners")
    if isinstance(corners, list):
        return [np.asarray(c, dtype=float) for c in corners]
    return None


def build_mesh(doc: dict[str, Any], ctx: Context, step: float = 0.4) -> dict[str, Any]:
    tol = float(ctx.thresholds["frame"]["node_tol_m"])
    kink_deg = float(ctx.thresholds["frame"]["kink_deg"])
    model = build_frame_model(doc, tol, kink_deg)

    by_member: dict[str, int] = {}
    line_info = []
    for li, L in enumerate(model["lines"]):
        for mid in L["ids"]:
            by_member[mid] = li
        dv = L["pts"][-1] - L["pts"][0]
        dv_len = float(np.linalg.norm(dv))
        if dv_len > 0.001:
            u = dv / dv_len
            devs = np.linalg.norm(np.cross(L["pts"] - L["pts"][0], u), axis=1)
            straight = bool(np.all(devs < 1e-7))
        else:
            straight = False
        line_info.append({
            "straight": straight,
            "basis": _basis(dv) if straight else np.eye(3),
        })

    nodes: list[np.ndarray] = []
    grid: dict[tuple[int, int, int], list[int]] = {}

    def node_of(p: np.ndarray) -> int:
        c = (int(round(p[0] / tol)), int(round(p[1] / tol)), int(round(p[2] / tol)))
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                for e in (-1, 0, 1):
                    for idx in grid.get((c[0] + a, c[1] + b, c[2] + e), ()):
                        if float(np.linalg.norm(nodes[idx] - p)) < tol:
                            return idx
        idx = len(nodes)
        nodes.append(p.copy())
        grid.setdefault(c, []).append(idx)
        return idx

    contacts = member_contacts(doc, tol)
    hits: dict[str, list[tuple[np.ndarray, int]]] = {}
    for c in contacts:
        nid = node_of(c["at"])
        hits.setdefault(c["a"], []).append((c["at"], nid))
        hits.setdefault(c["b"], []).append((c["at"], nid))

    supports = []
    for s in doc.get("frame", {}).get("supports", []):
        pt = np.asarray(s["at"], dtype=float)
        supports.append((pt, node_of(pt)))

    els = []
    member_meshes = {}
    for m in doc.get("frame", {}).get("members", []):
        sec = ctx.section(m)
        pts = member_polyline(m, 192)
        cum = _cum_lengths(pts)
        L_tot = float(cum[-1])
        knots = [(0.0, node_of(pts[0]), 1), (L_tot, node_of(pts[-1]), 1)]
        for pt, nid in hits.get(m["id"], []) + supports:
            d, s, _ = _project(pts, cum, pt)
            if d <= 0.012:
                knots.append((s, nid, 2))
        if m.get("shape") == "spline":
            for i in range(1, len(cum) - 1):
                knots.append((float(cum[i]), node_of(pts[i]), 0))
        knots.sort(key=lambda x: x[0])
        keep: list[tuple[float, int, int]] = []
        for q in knots:
            if keep and q[0] - keep[-1][0] < 0.002:
                if q[2] > keep[-1][2]:
                    keep[-1] = q
            else:
                keep.append(q)
        mlist: list[tuple[float, int]] = []
        for k in range(1, len(keep)):
            a, b = keep[k - 1], keep[k]
            n = max(1, math.ceil((b[0] - a[0]) / step))
            if not mlist:
                mlist.append((a[0], a[1]))
            for i in range(1, n + 1):
                s = a[0] + (b[0] - a[0]) * i / n
                if i == n:
                    mlist.append((b[0], b[1]))
                else:
                    pt, _, _ = _point_at(pts, cum, s)
                    mlist.append((s, node_of(pt)))
        for i in range(1, len(mlist)):
            if mlist[i][1] != mlist[i - 1][1]:
                els.append({
                    "a": mlist[i - 1][1],
                    "b": mlist[i][1],
                    "section": sec,
                    "member": m["id"],
                    "line": by_member[m["id"]],
                })
        member_meshes[m["id"]] = mlist

    # Compact nodes
    used_nodes: list[int] = []
    seen_used: set[int] = set()
    for e in els:
        for n in (e["a"], e["b"]):
            if n not in seen_used:
                seen_used.add(n)
                used_nodes.append(n)
    remap = {old: new for new, old in enumerate(used_nodes)}
    compact = np.asarray([nodes[old] for old in used_nodes], dtype=float)
    for e in els:
        e["a"] = remap[e["a"]]
        e["b"] = remap[e["b"]]
    for mid, mlist in member_meshes.items():
        member_meshes[mid] = [(s, remap[n]) for s, n in mlist]

    fixed = []
    fixed_set = set()
    for _, nid in supports:
        if nid not in remap:
            raise ValueError("Support not on mesh")
        cn = remap[nid]
        if cn not in fixed_set:
            fixed_set.add(cn)
            fixed.append(cn)

    # Loads (self-weight + panel roof loads)
    loads = np.zeros((len(compact), 3), dtype=float)
    kpa = roof_load_kpa(doc, ctx)
    self_N = 0.0
    roof_N = 0.0
    for e in els:
        W = float(np.linalg.norm(compact[e["b"]] - compact[e["a"]])) * e["section"]["props"]["mass_kg_m"] * 9.81
        loads[e["a"], 2] -= W / 2.0
        loads[e["b"], 2] -= W / 2.0
        self_N += W

    by_line: dict[int, list[dict[str, Any]]] = {}
    for e in els:
        by_line.setdefault(e["line"], []).append(e)

    line_proj_cache: dict[tuple[float, float, float], list[tuple[float, float, int]]] = {}

    def on_lines(p: np.ndarray) -> list[tuple[float, float, int]]:
        key = (float(p[0]), float(p[1]), float(p[2]))
        if key not in line_proj_cache:
            line_proj_cache[key] = [_project(L["pts"], L["cum"], p) for L in model["lines"]]
        return line_proj_cache[key]

    by_line_geom: dict[int | None, tuple[list[dict[str, Any]], np.ndarray, np.ndarray, np.ndarray]] = {}
    def _prep_line(cands: list[dict[str, Any]]):
        ea = np.asarray([compact[e["a"]] for e in cands], dtype=float)
        eb = np.asarray([compact[e["b"]] for e in cands], dtype=float)
        ev = eb - ea
        evv = np.einsum("ij,ij->i", ev, ev)
        return (cands, ea, ev, np.where(evv > 0.0, evv, 1.0))
    if els:
        by_line_geom[None] = _prep_line(els)
    for li, cands in by_line.items():
        by_line_geom[li] = _prep_line(cands)

    def load_point(p: np.ndarray, force_N: float, line_idx: int | None) -> None:
        nonlocal roof_N
        cands, ea, ev, evv = by_line_geom[line_idx if line_idx in by_line_geom else None]
        t = np.clip(np.einsum("ij,ij->i", p[None, :] - ea, ev) / evv, 0.0, 1.0)
        diff = p[None, :] - (ea + ev * t[:, None])
        d2 = np.einsum("ij,ij->i", diff, diff)
        idx = int(np.argmin(d2))
        be = cands[idx]
        bt = float(t[idx])
        loads[be["a"], 2] -= force_N * (1.0 - bt)
        loads[be["b"], 2] -= force_N * bt
        roof_N += force_N

    for panel in (doc.get("panels") or {}).get("items", []):
        if "disc" in panel and panel["disc"]:
            disc = panel["disc"]
            r = float(disc["radius_m"])
            c = np.asarray(disc["centre"], dtype=float)
            sweep = float(disc.get("sweep_deg", 360.0))
            A = math.pi * r * r * sweep / 360.0
            choices = []
            for li, L in enumerate(model["lines"]):
                if not L["closed"]:
                    continue
                err = float(
                    np.max(
                        np.abs(np.hypot(L["pts"][:, 0] - c[0], L["pts"][:, 1] - c[1]) - r)
                        + np.abs(L["pts"][:, 2] - c[2])
                    )
                )
                if err < 0.06:
                    choices.append((err, li))
            if not choices:
                raise ValueError("Disc perimeter has no supporting closed ring")
            choices.sort(key=lambda x: x[0])
            ring = [e for e in els if e["line"] == choices[0][1]]
            lengths = [float(np.linalg.norm(compact[e["b"]] - compact[e["a"]])) for e in ring]
            total = sum(lengths)
            for e, elen in zip(ring, lengths):
                W = A * kpa * 1000.0 * elen / total
                loads[e["a"], 2] -= W / 2.0
                loads[e["b"], 2] -= W / 2.0
                roof_N += W
            continue

        corners = panel_corners(panel)
        if not corners or len(corners) < 3:
            continue
        A = 0.0
        for i in range(1, len(corners) - 1):
            A += abs(float(np.cross(corners[i] - corners[0], corners[i + 1] - corners[0])[2])) / 2.0
        edge_count = len(corners)
        for i in range(edge_count):
            a = corners[i]
            b = corners[(i + 1) % edge_count]
            ap = on_lines(a)
            bp = on_lines(b)
            support = None
            for li, L in enumerate(model["lines"]):
                ud, us, _ = ap[li]
                vd, vs, _ = bp[li]
                if ud > 0.06 or vd > 0.06:
                    continue
                ds = vs - us
                if L["closed"] and abs(ds) > L["total"] / 2.0:
                    ds -= math.copysign(L["total"], ds)
                qual = ud + vd
                if support is None or qual < support[0]:
                    support = (qual, li, L, us, ds)
            edge_len = abs(support[4]) if support is not None else float(np.linalg.norm(b - a))
            n = max(2, math.ceil(edge_len / step))
            for j in range(n):
                if support is not None:
                    _, li, L, us, ds = support
                    ss = us + ds * (j + 0.5) / n
                    if L["closed"]:
                        ss = (ss + L["total"]) % L["total"]
                    pt, _, _ = _point_at(L["pts"], L["cum"], ss)
                    load_point(pt, A * kpa * 1000.0 / (edge_count * n), li)
                else:
                    pt = a + (b - a) * ((j + 0.5) / n)
                    load_point(pt, A * kpa * 1000.0 / (edge_count * n), None)

    return {
        "nodes": compact,
        "els": els,
        "fixed": fixed,
        "line_info": line_info,
        "model": model,
        "member_meshes": member_meshes,
        "loads": loads,
        "self_N": self_N,
        "roof_N": roof_N,
        "kpa": kpa,
    }


def element_matrices(
    p: np.ndarray,
    q: np.ndarray,
    sec: dict[str, Any],
    E: float,
    G: float,
    ra: np.ndarray,
    rb: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    d = (q - p) * 1000.0
    L = float(np.linalg.norm(d))
    if L < 0.1:
        raise ValueError("Element below 0.1 mm")
    R = _basis(d)
    pr = sec["props"]
    k = np.zeros((12, 12), dtype=float)
    ea = E * pr["area_mm2"] / L
    gj = G * pr["j_mm4"] / L
    k[0, 0] = k[6, 6] = ea
    k[0, 6] = k[6, 0] = -ea
    k[3, 3] = k[9, 9] = gj
    k[3, 9] = k[9, 3] = -gj
    for ids, I, sign in (([1, 5, 7, 11], pr["iy_mm4"], 1.0), ([2, 4, 8, 10], pr["ix_mm4"], -1.0)):
        b = 12.0 * E * I / (L**3)
        c = sign * 6.0 * E * I / (L**2)
        d0 = 4.0 * E * I / L
        e0 = 2.0 * E * I / L
        mat = np.array([[b, c, -b, c], [c, d0, -c, e0], [-b, -c, b, -c], [c, e0, -c, d0]])
        idx = np.ix_(ids, ids)
        k[idx] += mat
    T = np.zeros((12, 12), dtype=float)
    T[0:3, 0:3] = R
    T[3:6, 3:6] = R @ ra.T
    T[6:9, 6:9] = R
    T[9:12, 9:12] = R @ rb.T
    kg = T.T @ k @ T
    return kg, k, T


def solve_frame(mesh: dict[str, Any], ctx: Context, mode: str = "bolted") -> dict[str, Any]:
    nodes = mesh["nodes"]
    els = mesh["els"]
    fixed = mesh["fixed"]
    line_info = mesh["line_info"]
    loads = mesh["loads"]
    E = ctx.lim("steel.e_mpa")
    G = E / (2.0 * (1.0 + 0.3))

    # Collinear support check (matches wholeframe.mjs)
    if len(fixed) < 2:
        raise ValueError("Fewer than 2 supports")
    foot = nodes[fixed]
    a0 = foot[0]
    dists = np.linalg.norm(foot - a0, axis=1)
    b0 = foot[int(np.argmax(dists))]
    axis = _unit(b0 - a0)
    dev = float(np.max(np.linalg.norm(np.cross(foot - a0, axis), axis=1)))
    ext_moment_about_a = np.sum(np.cross(nodes - a0, loads), axis=0)
    if dev < 1e-7 and abs(float(np.dot(ext_moment_about_a, axis))) > 1e-3:
        raise ValueError("Collinear supports with unbalanced overturning moment")

    fixed_set = set(fixed)
    rot_groups: list[dict[Any, dict[str, Any]]] = [{} for _ in range(len(nodes))]
    all_groups: list[dict[str, Any]] = []
    for e in els:
        tag = "all" if mode == "rigid" else e["line"]
        for nid in (e["a"], e["b"]):
            if tag not in rot_groups[nid]:
                basis = np.eye(3) if mode == "rigid" else line_info[e["line"]]["basis"]
                g = {"node": nid, "line": e["line"], "basis": basis, "id": len(all_groups), "dofs": [-1, -1, -1]}
                all_groups.append(g)
                rot_groups[nid][tag] = g

    gauges: set[int] = set()
    if mode == "bolted":
        for li, info in enumerate(line_info):
            if info["straight"]:
                for g in all_groups:
                    if g["line"] == li:
                        gauges.add(g["id"])
                        break

    trans = [[-1, -1, -1] for _ in range(len(nodes))]
    N = 0
    for nid in range(len(nodes)):
        if nid not in fixed_set:
            for k in range(3):
                trans[nid][k] = N
                N += 1
        for g in rot_groups[nid].values():
            for k in range(3):
                if not (k == 0 and g["id"] in gauges):
                    g["dofs"][k] = N
                    N += 1

    rows_i: list[int] = []
    cols_j: list[int] = []
    vals: list[float] = []
    el_data = []
    for e in els:
        tag = "all" if mode == "rigid" else e["line"]
        ga = rot_groups[e["a"]][tag]
        gb = rot_groups[e["b"]][tag]
        dofs = trans[e["a"]] + ga["dofs"] + trans[e["b"]] + gb["dofs"]
        kg, kl, T = element_matrices(nodes[e["a"]], nodes[e["b"]], e["section"], E, G, ga["basis"], gb["basis"])
        el_data.append((e, dofs, kg, kl, T))
        for i in range(12):
            di = dofs[i]
            if di < 0:
                continue
            for j in range(12):
                dj = dofs[j]
                if dj >= 0 and kg[i, j] != 0.0:
                    rows_i.append(di)
                    cols_j.append(dj)
                    vals.append(float(kg[i, j]))

    K = csc_matrix((vals, (rows_i, cols_j)), shape=(N, N))
    F = np.zeros(N, dtype=float)
    for nid in range(len(nodes)):
        for k in range(3):
            if trans[nid][k] >= 0:
                F[trans[nid][k]] += loads[nid, k]

    diag = K.diagonal()
    if np.any(diag <= 0.0) or not np.all(np.isfinite(diag)):
        raise ValueError("Unrestrained or disconnected DOF")
    scale = 1.0 / np.sqrt(diag)
    S = csc_matrix((scale, (np.arange(N), np.arange(N))), shape=(N, N))
    Ks = S @ K @ S
    Fs = scale * F
    xs = spsolve(Ks, Fs)
    if not np.all(np.isfinite(xs)):
        raise ValueError("Singular or non-finite stiffness solve")
    x = scale * xs

    # Residual & reactions
    residual = np.zeros(N, dtype=float)
    reaction = np.zeros((len(nodes), 3), dtype=float)
    max_stress = 0.0
    max_bending_ratio = 0.0
    max_axial = 0.0
    stress_member = None
    cap_factor = ctx.lim("prelim.capacity_factor")

    for e, dofs, kg, kl, T in el_data:
        u = np.array([0.0 if d < 0 else x[d] for d in dofs], dtype=float)
        ul = T @ u
        fl = kl @ ul
        fg = kg @ u
        for i in range(12):
            if dofs[i] >= 0:
                residual[dofs[i]] += fg[i]
            if i % 6 < 3:
                reaction[e["a"] if i < 6 else e["b"], i % 6] += fg[i]
        sec = e["section"]
        pr = sec["props"]
        zx = pr["zx_mm3"]
        zy = pr["zy_mm3"]
        if sec["family"] == "CHS":
            s_mpa = max(math.hypot(fl[4], fl[5]), math.hypot(fl[10], fl[11])) / zx
        else:
            s_mpa = max(abs(fl[4]) / zx + abs(fl[5]) / zy, abs(fl[10]) / zx + abs(fl[11]) / zy)
        ax_mpa = max(abs(fl[0]), abs(fl[6])) / pr["area_mm2"]
        b_ratio = s_mpa / (cap_factor * sec["fy_mpa"])
        if b_ratio > max_bending_ratio:
            max_bending_ratio = b_ratio
            max_stress = s_mpa
            stress_member = e["member"]
        if ax_mpa > max_axial:
            max_axial = ax_mpa

    for nid in range(len(nodes)):
        for k in range(3):
            reaction[nid, k] -= loads[nid, k]
            if trans[nid][k] >= 0:
                residual[trans[nid][k]] -= loads[nid, k]

    scaled_residual = float(np.max(np.abs(residual * scale)))
    if not math.isfinite(scaled_residual) or scaled_residual > 1e-5:
        raise ValueError(f"Equilibrium residual {scaled_residual:.3e} exceeds 1e-5")

    load_z = float(np.sum(loads[:, 2]))
    support_z = float(np.sum(reaction[fixed, 2]))
    vert_eq_err = abs(load_z + support_z) / max(1.0, abs(load_z))

    # Global 3D moment equilibrium about first support node (m * N = N*m)
    m_loads = np.sum(np.cross(nodes - a0, loads), axis=0)
    m_react = np.sum(np.cross(nodes[fixed] - a0, reaction[fixed]), axis=0)
    moment_eq_err = float(np.linalg.norm(m_loads + m_react) / max(1.0, float(np.linalg.norm(m_loads))))

    disp = np.zeros((len(nodes), 3), dtype=float)
    for nid in range(len(nodes)):
        for k in range(3):
            if trans[nid][k] >= 0:
                disp[nid, k] = x[trans[nid][k]]

    # Stretch deflection comparison (matching wholeframe.mjs compare())
    limit = ctx.lim("prelim.deflection_span_ratio")
    arch_min = float(ctx.thresholds["frame"]["arch_min_rise_ratio"])
    sin_1deg = math.sin(math.pi / 180.0)
    stretch_rows = []
    for li, L in enumerate(mesh["model"]["lines"]):
        samples = []
        for mid in L["ids"]:
            for _, qn in mesh["member_meshes"][mid]:
                _, s_proj, _ = _project(L["pts"], L["cum"], nodes[qn])
                samples.append((s_proj, float(disp[qn, 2]), qn))
        samples.sort(key=lambda t: t[0])
        for st in L["stretches"]:
            is_arch = st["rise_ratio"] >= arch_min
            if not is_arch and math.hypot(st["dir"][0], st["dir"][1]) < sin_1deg:
                continue
            cands = []
            for s_p, u_z, qn in samples:
                for turn in ([0.0, L["total"]] if L["closed"] else [0.0]):
                    if st["from"] - 0.012 <= s_p + turn <= st["to"] + 0.012:
                        cands.append((s_p + turn, u_z, qn))
            if len(cands) < 2:
                continue
            cands.sort(key=lambda t: t[0])
            ca = min(cands, key=lambda t: abs(t[0] - st["from"]))
            cb = min(cands, key=lambda t: abs(t[0] - st["to"]))
            delta = 0.0
            for s_p, u_z, _ in cands:
                if st["kind"] == "span":
                    chord_u = ca[1] + (cb[1] - ca[1]) * (s_p - st["from"]) / (st["to"] - st["from"])
                    delta = max(delta, abs(u_z - chord_u))
                else:
                    ref_u = cb[1] if st["free"] == st["from"] else ca[1]
                    delta = max(delta, abs(u_z - ref_u))
            span_m = st["chord"] if is_arch else st["length"]
            allowed_mm = (span_m if st["kind"] == "span" else 2.0 * span_m) * 1000.0 / limit
            stretch_rows.append({
                "id": st["id"],
                "kind": st["kind"],
                "arch": is_arch,
                "whole_mm": delta,
                "allowed_mm": allowed_mm,
                "whole_ratio": delta / allowed_mm,
            })

    stretch_rows.sort(key=lambda r: -r["whole_ratio"])
    worst = stretch_rows[0] if stretch_rows else None
    return {
        "mode": mode,
        "nodes": len(nodes),
        "elements": len(els),
        "dofs": N,
        "deflection_ratio": worst["whole_ratio"] if worst else None,
        "deflection_member": worst["id"] if worst else None,
        "max_abs_disp_mm": float(np.max(np.abs(disp[:, 2]))),
        "bending_ratio": max_bending_ratio,
        "max_bending_mpa": max_stress,
        "bending_member": stress_member,
        "max_axial_mpa": max_axial,
        "scaled_residual": scaled_residual,
        "vertical_eq_err": vert_eq_err,
        "moment_eq_err": moment_eq_err,
        "load_N": -load_z,
        "reaction_N": support_z,
    }


def run_single(
    doc_path: Path, data_dir: Path, profile: str, mode: str, step: float
) -> dict[str, Any]:
    doc = json.loads(doc_path.read_text("utf-8"))
    prof = profile or doc.get("profile") or "robotic-forming"
    ctx = Context(data_dir, prof)
    mesh = build_mesh(doc, ctx, step=step)
    out: dict[str, Any] = {"file": doc_path.name, "profile": prof, "step_m": step}
    modes = ["bolted", "rigid"] if mode == "both" else [mode]
    for m in modes:
        try:
            out[m] = solve_frame(mesh, ctx, mode=m)
        except Exception as exc:
            out[m] = {"error": str(exc)}
    return out


def run_fixtures(mode: str, step: float, as_json: bool) -> int:
    fx_dir = REPO_ROOT / "judge" / "pilot" / "wholeframe-fixtures"
    expected = json.loads((fx_dir / "expected.json").read_text("utf-8"))
    results = []
    for case in expected["cases"]:
        cid = case["id"]
        doc_path = fx_dir / case["file"]
        data_dir = REPO_ROOT / case["data"]
        doc = json.loads(doc_path.read_text("utf-8"))
        has_panels = bool((doc.get("panels") or {}).get("items"))
        entry: dict[str, Any] = {
            "id": cid,
            "accepted": case.get("accepted"),
            "oracle_ratio": case.get("oracle_ratio"),
            "frame_04_ratio": (case.get("measurement") or {}).get("frame_04_ratio"),
            "has_panels": has_panels,
        }
        try:
            res = run_single(doc_path, data_dir, case["profile"], mode, step)
            entry.update(res)
            b = res.get("bolted")
            if isinstance(b, dict) and b.get("deflection_ratio") is not None and entry["oracle_ratio"]:
                entry["rel_diff_oracle"] = abs(b["deflection_ratio"] / entry["oracle_ratio"] - 1.0)
            if isinstance(b, dict) and b.get("deflection_ratio") is not None and entry["frame_04_ratio"]:
                entry["rel_diff_wf04"] = abs(b["deflection_ratio"] / entry["frame_04_ratio"] - 1.0)
        except Exception as exc:
            entry["error"] = str(exc)
        results.append(entry)

    if as_json:
        print(json.dumps(results, indent=2))
        return 0

    hdr = (
        f"{'fixture':<24} {'oracle':>8} {'wf_0.4':>8} {'py_bolt':>8} {'vs_orc':>8} "
        f"{'py_bend':>8} {'py_rig':>8} {'vert_eq':>9} {'mom_eq':>9} {'note'}"
    )
    print(hdr)
    print("-" * len(hdr))
    for r in results:
        b = r.get("bolted") if isinstance(r.get("bolted"), dict) else {}
        rg = r.get("rigid") if isinstance(r.get("rigid"), dict) else {}
        fmt = lambda v, f=".4f": "-" if v is None else format(v, f)
        note = ""
        if "error" in r:
            note = f"mesh_err: {r['error'][:36]}"
        elif "error" in b:
            note = f"bolt_err: {b['error'][:36]}"
        elif not r["has_panels"]:
            note = "frame-only (self-weight)"
        elif r["accepted"]:
            note = "accepted"
        else:
            note = "refusal-control"
        rel_o = f"{r['rel_diff_oracle'] * 100:.2f}%" if "rel_diff_oracle" in r else "-"
        print(
            f"{r['id']:<24} {fmt(r['oracle_ratio']):>8} {fmt(r['frame_04_ratio']):>8} "
            f"{fmt(b.get('deflection_ratio')):>8} {rel_o:>8} "
            f"{fmt(b.get('bending_ratio')):>8} {fmt(rg.get('deflection_ratio')):>8} "
            f"{fmt(b.get('vertical_eq_err'), '.1e'):>9} {fmt(b.get('moment_eq_err'), '.1e'):>9} {note}"
        )
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Independent 3D Euler-Bernoulli FE cross-checker for Framespec")
    ap.add_argument("design", nargs="?", help="Path to exported design.json")
    ap.add_argument("--fixtures", action="store_true", help="Run across judge/pilot/wholeframe-fixtures/*.json")
    ap.add_argument("--data", default="data", help="Data directory relative to repo root or absolute path")
    ap.add_argument("--profile", default="", help="Fabrication profile name (defaults to design.profile)")
    ap.add_argument("--mode", choices=("bolted", "rigid", "both"), default="both")
    ap.add_argument("--step", type=float, default=0.4, help="Max element subdivision length in metres")
    ap.add_argument("--json", action="store_true", help="Emit JSON output")
    args = ap.parse_args()

    if args.fixtures:
        return run_fixtures(args.mode, args.step, args.json)
    if not args.design:
        ap.error("Specify a design.json path or --fixtures")
    data_dir = Path(args.data)
    if not data_dir.is_absolute():
        data_dir = REPO_ROOT / data_dir
    res = run_single(Path(args.design), data_dir, args.profile, args.mode, args.step)
    print(json.dumps(res, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
