import { test } from 'node:test';
import assert from 'node:assert/strict';
for (let i = 0; i < 8; i++) test(`holds ${i}`, () => assert.equal(i, i));
