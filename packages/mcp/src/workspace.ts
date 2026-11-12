import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { refuse } from './validate.ts';

export function workspace(args: string[], cwd: string): string {
  let folder = cwd;
  if (args.length) {
    if (args.length !== 2 || args[0] !== '--workspace' || !args[1] || args[1].startsWith('--')) {
      refuse('server', 'workspace', 'invalid command line', 'use --workspace <existing directory>, or omit it for the working directory');
    }
    folder = resolve(cwd, args[1]);
  }
  try {
    if (lstatSync(folder).isDirectory()) return resolve(folder);
  } catch { /* A missing workspace is a configuration error, never an implicit parent write. */ }
  refuse('server', 'workspace', 'directory missing or linked', 'use --workspace with an existing ordinary directory');
}
