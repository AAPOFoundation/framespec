// A suite that hangs (fs-judge19): one quick test, then one that waits 20 s, far past the selftest's 3 s per-file timeout.
// The wait is bounded so that a runner which failed to kill it still ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
test('quick', () => assert.equal(1, 1));
test('hangs', () => new Promise(resolve => setTimeout(resolve, 20000)));
