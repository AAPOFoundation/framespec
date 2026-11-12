#!/usr/bin/env bash
# The whole repository as one score. A package's own line: node judge/check-run.mjs --suite stage --package <id>
set -uo pipefail
cd "$(dirname "$0")"
exec node judge/check-run.mjs --suite stage "$@"
