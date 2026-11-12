import { test } from 'node:test';
import assert from 'node:assert/strict';
for (let i = 0; i < 8; i++) test(`case ${i}`, () => assert.equal(i % 4, 0));
