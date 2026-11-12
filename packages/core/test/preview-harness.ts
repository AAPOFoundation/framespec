import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { createContext, runInContext } from 'node:vm';

export function dxfOutlines(text: string): Map<string, number[][]> {
  const lines = text.trim().split('\n'), outlines = new Map<string, number[][]>();
  let entity = '', layer = '', vertex: number[] | undefined;
  for (let i = 0; i < lines.length; i += 2) {
    const code = Number(lines[i]), value = lines[i + 1]!;
    if (code === 0) {
      if (vertex) { outlines.get(layer)!.push(vertex); vertex = undefined; }
      entity = value;
      if (entity === 'VERTEX') vertex = [0, 0];
    }
    if (entity === 'POLYLINE' && code === 8) { layer = value; outlines.set(layer, []); }
    if (vertex && code === 10) vertex[0] = Number(value);
    if (vertex && code === 20) vertex[1] = Number(value);
  }
  return outlines;
}

export function previewData(html: string) {
  const embedded = JSON.parse(html.match(/<script id="preview-data" type="application\/json">([\s\S]*?)<\/script>/)![1]!);
  const data = embedded.encoding === 'gzip-base64' ? JSON.parse(gunzipSync(Buffer.from(embedded.payload, 'base64')).toString()) : embedded;
  if (data.coordinate_encoding === 'delta') for (const item of [...data.members, ...data.panels]) {
    const previous = [0, 0, 0];
    for (const point of item.points) for (let k = 0; k < 3; k++) { previous[k]! += point[k]; point[k] = previous[k]! * data.quantum_m; }
  }
  return data;
}

/** Minimal canvas/DOM with observable uploads and camera matrices; no rendering is simulated. */
export async function runPreview(html: string) {
  const events = new Map<string, Map<string, Function>>(), nodes = new Map<string, any>();
  const uploads: { bytes: number; elements: number }[] = [], matrices: number[][] = [], draws: number[] = [];
  let queued: Function[] = [];
  function node(id = ''): any {
    if (nodes.has(id) && id) return nodes.get(id);
    const handlers = new Map<string, Function>(); events.set(id, handlers);
    const out = { style: {}, textContent: '', children: [] as any[], checked: true, value: 'type', width: 0, height: 0, clientHeight: 600,
      append(...children: any[]) { this.children.push(...children); }, replaceChildren() { this.children = []; },
      addEventListener(name: string, fn: Function) { handlers.set(name, fn); },
      getBoundingClientRect: () => ({ width: 900, height: 600 }), setPointerCapture() {}, getContext: () => gl };
    if (id) nodes.set(id, out); return out;
  }
  const gl = new Proxy({
    createShader: () => ({}), createProgram: () => ({}), createBuffer: () => ({}),
    getShaderParameter: () => true, getProgramParameter: () => true,
    getAttribLocation: (_: unknown, n: string) => ['p', 't', 'q'].indexOf(n), getUniformLocation: () => ({}),
    bufferData: (_: unknown, data: Float32Array | Uint8Array) => uploads.push({ bytes: data.byteLength, elements: data.length }),
    uniformMatrix4fv: (_: unknown, __: unknown, matrix: Float32Array) => matrices.push([...matrix]),
    drawArrays: (_: unknown, __: unknown, count: number) => draws.push(count),
  }, { get: (obj, key: string) => key in obj ? obj[key as keyof typeof obj] : /^[A-Z_]+$/.test(key) ? key : () => {} });
  node('preview-data').textContent = html.match(/<script id="preview-data" type="application\/json">([\s\S]*?)<\/script>/)![1]!;
  const ctx = createContext({ document: { getElementById: node, createElement: () => node(), createTextNode: (s: string) => s },
    requestAnimationFrame: (fn: Function) => { queued.push(fn); }, devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {},
    Blob, Response, DecompressionStream, atob, Uint8Array, Float32Array });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)![1]!;
  runInContext(script, ctx);
  const ready = runInContext('previewReady', ctx) as Promise<any>;
  let finished = false, error: unknown;
  ready.then(() => { finished = true; }, e => { error = e; finished = true; });
  async function flush() { const batch = queued; queued = []; for (const fn of batch) fn(); await new Promise(resolve => setImmediate(resolve)); }
  while (!finished) await flush();
  if (error) throw error;
  function fire(id: string, event: string, args: object = {}) {
    events.get(id)!.get(event)!({ preventDefault() {}, pointerId: 1, pointerType: 'mouse', button: 0,
      clientX: 0, clientY: 0, deltaMode: 0, ...args });
  }
  assert.ok(matrices.length > 0); assert.ok(matrices.flat().every(Number.isFinite));
  return { nodes, uploads, matrices, draws, fire, flush, ready: await ready };
}
