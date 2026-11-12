import type { Readable, Writable } from 'node:stream';

export const MAX_FRAME_BYTES = 4 * 1024 * 1024;
type Receive = (message: unknown) => Promise<object | undefined>;
const error = (code: number, message: string) => ({ jsonrpc: '2.0', id: null, error: { code, message } });

/** Backpressure covers both directions; calls are processed in wire order, including at EOF. */
export async function transport(receive: Receive, input: Readable = process.stdin, output: Writable = process.stdout): Promise<void> {
  let chunks: Buffer[] = [], size = 0, oversized = false, broken = false;
  const fail = () => { broken = true; input.destroy(); };
  output.on('error', fail);
  const send = async (message: object) => {
    if (broken) return;
    await new Promise<void>(done => output.write(JSON.stringify(message) + '\n', failure => { if (failure) fail(); done(); }));
  };
  const finish = async () => {
    const data = Buffer.concat(chunks, size);
    chunks = []; size = 0;
    if (oversized) { oversized = false; await send(error(-32600, 'Frame exceeds 4 MiB; send one smaller request')); return; }
    const text = data.toString('utf8').trim();
    if (!text) return;
    let message: unknown;
    try { message = JSON.parse(text); } catch { await send(error(-32700, 'Parse error')); return; }
    const answer = await receive(message);
    if (answer) await send(answer);
  };
  try {
    for await (const chunk of input) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      let start = 0;
      while (start < bytes.length && !broken) {
        const newline = bytes.indexOf(10, start), end = newline < 0 ? bytes.length : newline;
        const part = bytes.subarray(start, end);
        if (!oversized && size + part.length > MAX_FRAME_BYTES) { oversized = true; chunks = []; size = 0; }
        if (!oversized && part.length) { chunks.push(part); size += part.length; }
        if (newline < 0) break;
        await finish(); start = newline + 1;
      }
    }
    if (!broken && (size || oversized)) await finish();
  } catch (failure) { if (!broken) throw failure; }
  finally { output.off('error', fail); }
}
