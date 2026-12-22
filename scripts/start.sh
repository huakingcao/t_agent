#!/usr/bin/env bash
set -euo pipefail
task_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$task_root"
export HAPPY_HOME_DIR="$task_root/.state/happy"
export HAPPY_LOCAL_CORE_ROOT="$task_root"
export CODEX_HOME="${CODEX_HOME:-$HOME/.codex}"
exec node src/server.mjs
