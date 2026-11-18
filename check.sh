#!/usr/bin/env bash
# Run the instrument before trusting any product test or score.
set -euo pipefail
cd "$(dirname "$0")"
node judge/selftest.mjs
status=0
node --test --test-concurrency=2 packages/core/test/*.test.ts packages/mcp/test/*.test.ts || status=$?
node judge/lint.mjs || status=$?
node judge/check-run.mjs --suite stage --package fs-mcp "$@" || status=$?
exit "$status"
