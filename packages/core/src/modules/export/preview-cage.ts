import type { DesignDoc, Point3 } from '../../model.ts';
import { runtime } from './preview-runtime.ts';
import { webgl } from './preview-webgl.ts';

/**
 * The cage in the preview (contract section 7; the embedded form is judge/CAGE-CONTRACT-NOTES.md, "Preview cage form"). A cage design's preview-data gains one key,
 * `cage`: the document's vertices (plain metres, whatever the page's coordinate encoding), the cycle of every face, the creased edges as recorded, the ascending indices of the
 * irregular live vertices, and the ids of the connections that carry a `node` record. The page draws the wireframe, the irregular-vertex markers and the node markers from that
 * one copy; the nodes' positions are `node_marks` beside it (a connection's `at`, which the page has no other source for). A design of any other surface kind gets none of this,
 * and its page is byte for byte the page it was before.
 */
export type PreviewCage = { vertices: Point3[]; faces: number[][]; sharp: [number, number][]; irregular: number[]; nodes: string[] };
export type CageParts = { cage: PreviewCage; node_marks: { id: string; at: Point3 }[] };

const key = (a: number, b: number) => a < b ? `${a},${b}` : `${b},${a}`;
/**
 * The live vertices of class `irregular` (contract section 3), read from the cycles and the creased edges alone: a vertex is regular when it has four edges and four faces and no
 * sharp edge, or two sharp edges that continue one another (a boundary vertex with three edges and two faces; a creased vertex with four edges and four faces whose two sharp
 * edges do not bound one face); a boundary edge, one with a single face, is sharp. Every other live vertex is irregular. This is written from the contract and not from the cage
 * module, which an export module does not import; cage-preview.test.ts compares it with the cage module's own classification.
 */
export function irregularVertices(faces: number[][], sharp: [number, number][]): number[] {
  const creased = new Set(sharp.map(([a, b]) => key(a, b))), count = new Map<string, number>(), around = new Map<number, { f: number; c: number }[]>();
  faces.forEach((cycle, f) => cycle.forEach((v, c) => {
    const next = cycle[(c + 1) % cycle.length]!, k = key(v, next);
    count.set(k, (count.get(k) ?? 0) + 1);
    const list = around.get(v) ?? []; list.push({ f, c }); around.set(v, list);
  }));
  const out: number[] = [];
  for (const v of [...around.keys()].sort((a, b) => a - b)) {
    const incident = around.get(v)!, near = new Set<number>();
    for (const { f, c } of incident) { const cycle = faces[f]!; near.add(cycle[(c + 1) % cycle.length]!); near.add(cycle[(c + cycle.length - 1) % cycle.length]!); }
    const edges = [...near].sort((a, b) => a - b).map(w => ({ w, faces: count.get(key(v, w))!, sharp: count.get(key(v, w)) === 1 || creased.has(key(v, w)) }));
    const hard = edges.filter(e => e.sharp), n = edges.length, k = hard.length, nf = incident.length, boundary = edges.some(e => e.faces === 1);
    let regular = k === 0 && n === 4 && nf === 4;
    if (k === 2 && boundary && n === 3 && nf === 2) regular = true;
    else if (k === 2 && !boundary && n === 4 && nf === 4) {
      const together = incident.some(({ f, c }) => { const cycle = faces[f]!, two = [cycle[(c + 1) % 4]!, cycle[(c + 3) % 4]!]; return two.includes(hard[0]!.w) && two.includes(hard[1]!.w); });
      regular = !together;
    }
    if (!regular) out.push(v);
  }
  return out;
}

/** The embedded cage and the node positions of a cage design; undefined for any other design (and for a cage document that records no cage). */
export function cageParts(doc: DesignDoc): CageParts | undefined {
  const surface = doc.surface;
  if (surface.kind !== 'cage' || !Array.isArray(surface.cage?.vertices) || !Array.isArray(surface.cage?.faces)) return undefined;
  const faces = surface.cage.faces.map(f => [...f.v]), sharp = (surface.cage.sharp ?? []).map(e => [...e] as [number, number]);
  const marks = (doc.connections ?? []).filter(c => c.node).map(c => ({ id: c.id, at: [...c.at] as Point3 }));
  return { cage: { vertices: surface.cage.vertices.map(p => [...p] as Point3), faces, sharp, irregular: irregularVertices(faces, sharp), nodes: marks.map(m => m.id) }, node_marks: marks };
}

/** The control, beside Frame and Panels: exactly one checkbox with id "cage" in a label that reads "Cage" (the form the judge reads). */
export const cageControl = '<label><input id="cage" type="checkbox" checked>Cage</label>';
export const cageStyle = `:root{--cage:#c4620c;--cage-irregular:#be2882;--cage-node:#6040be}
@media(prefers-color-scheme:dark){:root{--cage:#ffb060;--cage-irregular:#ff6ebe;--cage-node:#b096ff}}
#legend i.cage-edge{height:3px;border:0;border-radius:0;background:var(--cage)}#legend i.cage-irregular{border-color:var(--cage-irregular);background:var(--cage-irregular)}
#legend i.cage-node{border:3px solid var(--cage-node);border-radius:50%;background:transparent}
`;

/** Replace `from` by `to` in `source`; the anchor must occur exactly once, or the page's scripts have moved from under this module. */
function patch(source: string, pairs: [string, string][]): string {
  let out = source;
  for (const [from, to] of pairs) {
    const at = out.indexOf(from);
    if (at < 0 || out.indexOf(from, at + 1) >= 0) throw new Error(`export.preview: cage patch anchor is not unique: ${from.slice(0, 50)}`);
    out = out.slice(0, at) + to + out.slice(at + from.length);
  }
  return out;
}

const cageDraw = String.raw`
    if(showCage&&(groups.cageNear.length||groups.marks.length)){
      gl.uniform1f(mode,dark?1:0);
      gl.disable(gl.DEPTH_TEST); batch(groups.cageFar,gl.LINES);
      gl.enable(gl.DEPTH_TEST); batch(groups.cageNear,gl.LINES);
      gl.disable(gl.DEPTH_TEST); batch(groups.marks,gl.LINES);
      gl.enable(gl.DEPTH_TEST); gl.uniform1f(mode,byProblem?1:0);
    }
`;
const cageBuild = String.raw`
    buildCage();
  }
  const cageColours={near:[[196,98,12],[255,176,96]],far:[[226,186,150],[128,90,56]],irregular:[[190,40,130],[255,110,190]],node:[[96,64,190],[176,150,255]]};
  function buildCage() {
    const cage=data.cage; if(!cage) return;
    const unit=p=>p.map((v,k)=>(v-centre[k])/radius), solid=(count,colour)=>{const out=[];for(let i=0;i<count;i++)out.push(colour[0],colour[1],colour[2],255);return out;};
    const edges=[],seen=new Set();
    for(const cycle of cage.faces) for(let c=0;c<cycle.length;c++) {
      const a=cycle[c], b=cycle[(c+1)%cycle.length], id=a<b?a+','+b:b+','+a;
      if(seen.has(id)) continue; seen.add(id); edges.push(...unit(cage.vertices[a]),...unit(cage.vertices[b]));
    }
    const count=edges.length/3;
    upload(edges,solid(count,cageColours.near[0]),solid(count,cageColours.near[1]),groups.cageNear);
    upload(edges,solid(count,cageColours.far[0]),solid(count,cageColours.far[1]),groups.cageFar);
    const size=0.03, axes=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    function marker(at,shape,out) {
      const c=unit(at), tip=v=>c.map((x,k)=>x+v[k]*size);
      if(shape==='irregular') {
        for(let i=0;i<6;i++) for(let j=i+1;j<6;j++) if(Math.floor(i/2)!==Math.floor(j/2)) out.push(...tip(axes[i]),...tip(axes[j]));
      } else {
        for(const s of [[1,1],[1,-1],[-1,1],[-1,-1]]) out.push(...tip([s[0]*0.8,s[1]*0.8,0.8]),...tip([-s[0]*0.8,-s[1]*0.8,-0.8]));
      }
    }
    const irregular=[],nodes=[];
    for(const v of cage.irregular) marker(cage.vertices[v],'irregular',irregular);
    const at=new Map((data.node_marks||[]).map(m=>[m.id,m.at]));
    for(const id of cage.nodes||[]) if(at.has(id)) marker(at.get(id),'node',nodes);
    upload(irregular,solid(irregular.length/3,cageColours.irregular[0]),solid(irregular.length/3,cageColours.irregular[1]),groups.marks);
    upload(nodes,solid(nodes.length/3,cageColours.node[0]),solid(nodes.length/3,cageColours.node[1]),groups.marks);
`;
const cageLegend = String.raw`
    if(data.cage){
      const rows=[['cage-edge','Cage edge'],['cage-irregular','Irregular vertex · '+data.cage.irregular.length]];
      if(data.cage.nodes&&data.cage.nodes.length)rows.push(['cage-node','Recorded node · '+data.cage.nodes.length]);
      for(const [className,text] of rows){const item=document.createElement('span'),swatch=document.createElement('i');swatch.className=className;item.append(swatch,document.createTextNode(text));get('legend').append(item);}
    }
`;

/** The page's graphics script for a cage design: the common one with the cage's wireframe and markers added. */
export const cageWebgl = patch(webgl, [
  ['const groups = {panels:[],frame:[]};', 'const groups = {panels:[],frame:[],cageNear:[],cageFar:[],marks:[]};'],
  ['for (const item of [...data.members,...data.panels]) for (const p of item.points)',
    'for (const item of [...data.members,...data.panels,...(data.cage?[{points:data.cage.faces.flat().map(i=>data.cage.vertices[i])}]:[])]) for (const p of item.points)'],
  ["      if(data.members.length>1000) await pause();\n    }\n  }", `      if(data.members.length>1000) await pause();\n    }${cageBuild}  }`],
  ['function draw(yaw,pitch,zoom,showFrame,showPanels,byProblem) {', 'function draw(yaw,pitch,zoom,showFrame,showPanels,byProblem,showCage) {'],
  ['    if(showFrame) batch(groups.frame,gl.LINES);\n', `    if(showFrame) batch(groups.frame,gl.LINES);${cageDraw}`],
]);
/** The page's control script for a cage design: the common one with the Cage control wired in and its legend. */
export const cageRuntime = patch(runtime, [
  ["get('mode').value==='problem');}", "get('mode').value==='problem',get('cage').checked);}"],
  ["for(const id of ['frame','panels','mode'])", "for(const id of ['frame','panels','cage','mode'])"],
  ["get('legend').replaceChildren();", `get('legend').replaceChildren();${cageLegend}`],
  ["(!data.panels.length&&!data.members.length?' · No frame or panels yet':'');",
    "(data.cage?' · cage '+data.cage.faces.length+' faces, '+data.cage.irregular.length+' irregular vertices':'')+\n    (!data.panels.length&&!data.members.length?' · No frame or panels yet':'');"],
]);
