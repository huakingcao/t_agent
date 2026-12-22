#!/usr/bin/env bash
set -euo pipefail
task_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$task_root"
command -v node >/dev/null
command -v python3 >/dev/null
npm ci
node scripts/setup.mjs "$@"
npm test
printf '%s\n' 'Ready. Run scripts/start.sh; install the service separately if desired.'
